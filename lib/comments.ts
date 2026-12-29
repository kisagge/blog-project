import "server-only";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/app/generated/prisma/client";
import { CommentSchema } from "@/lib/validation";
import { getReactionSummaries } from "@/lib/comment-reactions";
import type { ReactionSummary } from "@/lib/reactions";
import { visibleFeedWhere } from "@/lib/feed-access";
import { closeReportsFor } from "@/lib/reports";
import { blockBetween } from "@/lib/blocks";

type AddInput = {
  feedId: string;
  userId: string;
  content: string;
  parentId?: string | null;
};
type AddResult = { ok: true; id: string } | { ok: false; error: string };

// 댓글 본문 검증(작성·수정 공용). 실패면 첫 오류 메시지.
function parseCommentContent(
  content: string,
): { ok: true; content: string } | { ok: false; error: string } {
  const parsed = CommentSchema.safeParse({ content });
  if (!parsed.success)
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "내용을 확인하세요.",
    };
  return { ok: true, content: parsed.data.content };
}

const BLOCKED_BY_ME =
  "차단한 회원과는 댓글을 주고받을 수 없습니다. 차단을 해제하면 다시 할 수 있습니다.";

export async function addComment(input: AddInput): Promise<AddResult> {
  const parsed = parseCommentContent(input.content);
  if (!parsed.ok) return parsed;

  // 차단 사이(lib/blocks)엔 상대 글에 댓글·상대 댓글에 답글 불가. 막힌 쪽엔 일반 문구, 차단한 쪽엔 해제 안내.
  const feed = await prisma.feed.findUnique({
    where: { id: input.feedId },
    select: { authorId: true },
  });
  if (feed?.authorId) {
    const block = await blockBetween(input.userId, feed.authorId);
    if (block === "by-me") return { ok: false, error: BLOCKED_BY_ME };
    if (block === "by-them")
      return { ok: false, error: "이 글에는 댓글을 달 수 없습니다." };
  }

  let parentUserId: string | null = null;
  if (input.parentId) {
    const parent = await prisma.comment.findUnique({
      where: { id: input.parentId },
      select: { feedId: true, parentId: true, userId: true },
    });
    if (!parent || parent.feedId !== input.feedId)
      return { ok: false, error: "원댓글을 찾을 수 없습니다." };
    if (parent.parentId)
      return { ok: false, error: "대댓글에는 답글을 달 수 없습니다." };
    parentUserId = parent.userId;
    const block = await blockBetween(input.userId, parent.userId);
    if (block === "by-me") return { ok: false, error: BLOCKED_BY_ME };
    if (block === "by-them")
      return { ok: false, error: "이 댓글에는 답글을 달 수 없습니다." };
  }

  // 확인과 쓰기 사이에 차단이 끼어들면 차단 뒤 댓글이 남는다 → 쓰기 직전에 같은 트랜잭션에서 한 번 더 확인.
  const others = [feed?.authorId, parentUserId].filter((x): x is string => !!x);
  const c = await prisma.$transaction(async (tx) => {
    for (const other of others)
      if (await blockBetween(input.userId, other, tx)) return null;
    return tx.comment.create({
      data: {
        feedId: input.feedId,
        userId: input.userId,
        content: parsed.content,
        parentId: input.parentId ?? null,
      },
      select: { id: true },
    });
  });
  if (!c) return { ok: false, error: "이 글에는 댓글을 달 수 없습니다." };
  return { ok: true, id: c.id };
}

export type CommentSort = "popular" | "newest";

export type CommentNode = {
  id: string;
  nickname: string;
  userId: string;
  authorRole: "member" | "admin" | "withdrawn"; // 회원 작성자만 프로필 링크 노출용(관리자·탈퇴 회원은 링크 없음)
  content: string;
  deleted: boolean;
  hidden: boolean; // 신고로 가려짐(모더레이션). content는 비움.
  edited: boolean; // 작성자가 수정함("(수정됨)" 표시).
  createdAt: string;
  likeCount: number;
  liked: boolean;
  reactions: ReactionSummary[]; // 이모지 리액션(세트 순서, count>0만)
  replies: CommentNode[];
  // 상위 댓글만: 전체 답글 수와, 아직 안 받은 답글이 있으면 이어 받을 커서(없으면 null). 답글은 한 번에
  // REPLY_PAGE_SIZE개씩 — 예전엔 스레드의 답글을 전부 읽어 큰 스레드 하나가 글 화면을 무겁게 했다.
  replyCount?: number;
  replyCursor?: string | null;
};

// 실시간(SSE) 댓글 이벤트 — 서버 액션이 publish, 클라이언트가 트리에 병합.
export type CommentEvent =
  | { kind: "created"; parentId: string | null; node: CommentNode }
  | { kind: "edited"; id: string; content: string }
  | { kind: "likeCount"; id: string; count: number }
  | { kind: "reaction"; id: string; emoji: string; count: number }
  | { kind: "deleted"; id: string; parentId?: string | null };

// 피드 채널(`feed:{id}`)이 나르는 이벤트 union — 댓글 이벤트 + 글(게시물) 좋아요 수 + 글 이모지 리액션.
// 한 SSE 연결을 댓글 섹션·좋아요·리액션 버튼이 공유(feed-events-context.tsx)하며 kind로 분기.
export type FeedEvent =
  | CommentEvent
  | { kind: "feedLike"; count: number }
  | { kind: "feedReaction"; emoji: string; count: number };

function toNode(
  c: {
    id: string;
    userId: string;
    content: string;
    deletedAt: Date | null;
    hiddenAt: Date | null;
    editedAt: Date | null;
    createdAt: Date;
    user: { nickname: string; role: string };
    likeCount: number;
  },
  likedIds: Set<string>,
  reactionsById: Map<string, ReactionSummary[]>,
): Omit<CommentNode, "replies"> {
  const deleted = c.deletedAt !== null;
  const hidden = c.hiddenAt !== null;
  return {
    id: c.id,
    userId: c.userId,
    nickname: c.user.nickname,
    authorRole:
      c.user.role === "admin" || c.user.role === "withdrawn"
        ? c.user.role
        : "member",
    content: deleted || hidden ? "" : c.content,
    deleted,
    hidden,
    edited: c.editedAt !== null,
    createdAt: c.createdAt.toISOString(),
    likeCount: c.likeCount,
    liked: likedIds.has(c.id),
    // 삭제·숨김 댓글은 리액션 비노출(본문도 비움).
    reactions: deleted || hidden ? [] : (reactionsById.get(c.id) ?? []),
  };
}

export const COMMENT_PAGE_SIZE = 25;
export const REPLY_PAGE_SIZE = 50; // 스레드당 한 번에 받는 답글 수
const REPLY_ORDER = [{ createdAt: "asc" as const }, { id: "asc" as const }];

// 답글 커서: 마지막으로 받은 답글의 (시각, id) — 그 뒤부터 이어 받는다(중간 답글이 지워져도 어긋나지 않게).
const encodeCursor = (r: { createdAt: Date; id: string }) =>
  `${r.createdAt.toISOString()}|${r.id}`;
function decodeCursor(s: string): { createdAt: Date; id: string } | null {
  const [iso, id] = s.split("|");
  const createdAt = new Date(iso ?? "");
  return id && !Number.isNaN(createdAt.getTime()) ? { createdAt, id } : null;
}

const NODE_SELECT = {
  id: true,
  userId: true,
  content: true,
  deletedAt: true,
  hiddenAt: true,
  editedAt: true,
  createdAt: true,
  parentId: true,
  user: { select: { nickname: true, role: true } },
  // 좋아요 수는 트리거가 유지하는 열 — 관계 개수(_count)는 Prisma가 사이트 전체 CommentLike를 집계해 느렸다.
  likeCount: true,
} as const;

export type CommentPage = { items: CommentNode[]; total: number };

// 상위 댓글을 sort(기본 인기순) + skip/take로 페이지네이션. 각 상위의 대댓글은 시간순 동봉.
// total은 상위 댓글 전체 수("더보기" 노출 판단용).
export async function getFeedComments(
  feedId: string,
  opts: {
    sort?: CommentSort;
    skip?: number;
    take?: number;
    viewerUserId?: string;
  } = {},
): Promise<CommentPage> {
  const {
    sort = "popular",
    skip = 0,
    take = COMMENT_PAGE_SIZE,
    viewerUserId,
  } = opts;
  const orderBy =
    sort === "popular"
      ? [
          // 소프트 삭제된 댓글("삭제된 댓글")은 과거 좋아요로 상위에 뜨지 않도록
          // 미삭제(null)를 먼저, 삭제(timestamp)를 하단으로.
          { deletedAt: { sort: "asc" as const, nulls: "first" as const } },
          { likeCount: "desc" as const },
          { createdAt: "desc" as const },
        ]
      : [{ createdAt: "desc" as const }];

  const [total, topRows] = await Promise.all([
    prisma.comment.count({ where: { feedId, parentId: null } }),
    prisma.comment.findMany({
      where: { feedId, parentId: null },
      orderBy,
      skip,
      take,
      select: NODE_SELECT,
    }),
  ]);

  return { items: await buildTree(topRows, viewerUserId), total };
}

type NodeRow = Prisma.CommentGetPayload<{ select: typeof NODE_SELECT }>;

// 댓글 행 → 노드(뷰어 좋아요·리액션 포함, 답글 없음). 트리·답글 더 보기 공용.
async function decorate(
  rows: NodeRow[],
  viewerUserId?: string,
): Promise<CommentNode[]> {
  const ids = rows.map((r) => r.id);
  const [likedIds, reactionsById] = await Promise.all([
    viewerUserId && ids.length
      ? prisma.commentLike
          .findMany({
            where: { userId: viewerUserId, commentId: { in: ids } },
            select: { commentId: true },
          })
          .then((rows) => new Set(rows.map((r) => r.commentId)))
      : Promise.resolve(new Set<string>()),
    getReactionSummaries(ids, viewerUserId),
  ]);
  return rows.map((r) => ({
    ...toNode(r, likedIds, reactionsById),
    replies: [],
  }));
}

// 상위 댓글 행 → 트리(각 상위에 답글을 시간순으로 앞에서 REPLY_PAGE_SIZE개 + 전체 수·커서). 목록·링크 스레드 공용.
// replyTake: 스레드별로 더 받을 개수(댓글 링크가 앞 묶음 밖 답글을 가리킬 때).
async function buildTree(
  topRows: NodeRow[],
  viewerUserId?: string,
  replyTake: Record<string, number> = {},
): Promise<CommentNode[]> {
  const topIds = topRows.map((t) => t.id);
  const counts = topIds.length
    ? await prisma.comment.groupBy({
        by: ["parentId"],
        where: { parentId: { in: topIds } },
        _count: { _all: true },
      })
    : [];
  const countOf = new Map(counts.map((c) => [c.parentId!, c._count._all]));
  // 스레드마다 앞에서 N+1개(하나 더 — 남은 답글이 있는지 판정, 전체 수와 비교하면 그사이 달린 답글에 어긋남)를
  // 윈도 함수 한 번으로. 예전엔 스레드마다 쿼리를 차례로 돌렸다(답글 681개 글에서 쿼리 71개 → 23개, 실측).
  const threads = topIds.filter((id) => countOf.get(id));
  const takeOf = (id: string) => Math.max(replyTake[id] ?? 0, REPLY_PAGE_SIZE);
  const maxTake = Math.max(0, ...threads.map(takeOf));
  const picked = threads.length
    ? await prisma.$queryRaw<
        { id: string; parentId: string; rn: bigint | number }[]
      >`
        SELECT id, parentId, rn FROM (
          SELECT id, parentId, ROW_NUMBER() OVER (
            PARTITION BY parentId ORDER BY createdAt, id
          ) AS rn
          FROM "Comment" WHERE parentId IN (${Prisma.join(threads)})
        ) WHERE rn <= ${maxTake + 1}`
    : [];
  const keep = new Set<string>();
  const hasMore = new Set<string>();
  for (const p of picked) {
    if (Number(p.rn) <= takeOf(p.parentId)) keep.add(p.id);
    else if (Number(p.rn) === takeOf(p.parentId) + 1) hasMore.add(p.parentId);
  }
  const replyRows = keep.size
    ? await prisma.comment.findMany({
        where: { id: { in: [...keep] } },
        orderBy: REPLY_ORDER,
        select: NODE_SELECT,
      })
    : [];

  const [tops, replies] = await Promise.all([
    decorate(topRows, viewerUserId),
    decorate(replyRows, viewerUserId),
  ]);
  const byId = new Map(tops.map((n) => [n.id, n]));
  replyRows.forEach((r, i) => byId.get(r.parentId!)?.replies.push(replies[i]));
  return tops.map((t) => {
    const last = replyRows.findLast((r) => r.parentId === t.id);
    return {
      ...t,
      // 표시용 전체 수 — 그사이 달린 답글로 받은 수보다 작아지지 않게
      replyCount: Math.max(countOf.get(t.id) ?? 0, t.replies.length),
      replyCursor: last && hasMore.has(t.id) ? encodeCursor(last) : null,
    };
  });
}

// 답글 더 보기: 이 글의 상위 댓글(parentId)에 달린 답글을 커서 뒤로 REPLY_PAGE_SIZE개. 다음 커서(없으면 null).
// 다른 글의 댓글·답글을 부모로 주거나 커서가 망가졌으면 빈 결과.
export async function getMoreReplies(
  feedId: string,
  parentId: string,
  cursor: string,
  viewerUserId?: string,
): Promise<{ nodes: CommentNode[]; cursor: string | null }> {
  const after = decodeCursor(cursor);
  const parent =
    after &&
    (await prisma.comment.findFirst({
      where: { id: parentId, feedId, parentId: null },
      select: { id: true },
    }));
  if (!after || !parent) return { nodes: [], cursor: null };
  const rows = await prisma.comment.findMany({
    where: {
      parentId,
      OR: [
        { createdAt: { gt: after.createdAt } },
        { createdAt: after.createdAt, id: { gt: after.id } },
      ],
    },
    orderBy: REPLY_ORDER,
    take: REPLY_PAGE_SIZE + 1,
    select: NODE_SELECT,
  });
  const page = rows.slice(0, REPLY_PAGE_SIZE);
  return {
    nodes: await decorate(page, viewerUserId),
    cursor:
      rows.length > REPLY_PAGE_SIZE
        ? encodeCursor(page[page.length - 1])
        : null,
  };
}

// 댓글 링크(?c=)가 가리키는 스레드(상위 댓글 + 답글). 글 화면은 정렬 기준 첫 페이지만 불러와,
// 댓글이 많은 글에선 알림·프로필의 링크가 첫 페이지 밖이라 "찾을 수 없는 댓글"이 떴다 → 첫 페이지에
// 없으면 그 스레드를 따로 불러와 목록 위에 보여 준다. 이미 있거나 이 글의 댓글이 아니면(다른 글 댓글이
// 섞이지 않게) null. 숨김·삭제 댓글은 목록과 같은 기준(본문 비움).
export async function linkedCommentThread(
  feedId: string,
  loaded: CommentNode[],
  commentId: string | undefined,
  viewerUserId?: string,
): Promise<CommentNode | null> {
  if (!commentId) return null;
  if (
    loaded.some(
      (t) => t.id === commentId || t.replies.some((r) => r.id === commentId),
    )
  )
    return null;
  const c = await prisma.comment.findFirst({
    where: { id: commentId, feedId },
    select: { id: true, parentId: true, createdAt: true },
  });
  if (!c) return null;
  const root = await prisma.comment.findUnique({
    where: { id: c.parentId ?? c.id },
    select: NODE_SELECT,
  });
  if (!root) return null;
  // 가리킨 답글이 앞 묶음 밖이면 그 답글까지 받는다(몇 번째인지 세어서).
  const position = c.parentId
    ? await prisma.comment.count({
        where: {
          parentId: c.parentId,
          OR: [
            { createdAt: { lt: c.createdAt } },
            { createdAt: c.createdAt, id: { lte: c.id } },
          ],
        },
      })
    : 0;
  return (
    (await buildTree([root], viewerUserId, { [root.id]: position }))[0] ?? null
  );
}

// parentId: 지운 댓글의 부모(답글이면) — 실시간 삭제 이벤트가 큰 스레드의 답글 수를 맞추게.
type DelResult =
  { ok: true; parentId: string | null } | { ok: false; error: string };

export async function deleteComment(
  id: string,
  actorUserId: string,
  isAdmin = false,
): Promise<DelResult> {
  const c = await prisma.comment.findUnique({
    where: { id },
    select: { userId: true, parentId: true },
  });
  if (!c) return { ok: false, error: "댓글을 찾을 수 없습니다." };
  if (!isAdmin && c.userId !== actorUserId)
    return { ok: false, error: "삭제 권한이 없습니다." };
  // 답글이 없을 때만 완전 삭제 — "답글 없음"을 확인한 뒤 지우기 전에 다른 회원이 답글을 달면, 예전엔
  // 부모 삭제가 그 답글까지 함께 지웠다(Cascade). 확인과 삭제를 조건부 한 문장으로 하고, 그사이 답글이
  // 생겼으면(지운 행 0) 답글이 있는 경우처럼 삭제 표시로.
  // (답글 수를 따로 세지 않는다 — 관계 개수는 사이트 전체 댓글을 집계한다.)
  const { count: removed } = await prisma.comment.deleteMany({
    where: { id, replies: { none: {} } },
  });
  if (removed === 0)
    await prisma.comment.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  // 지워진(또는 삭제 표시된) 댓글의 대기 신고는 처리할 수 없으니 닫는다 — 관리자 배지가 틀리지 않게.
  await closeReportsFor("comment", [id]);
  return { ok: true, parentId: c.parentId };
}

type EditResult = { ok: true; content: string } | { ok: false; error: string };

// 작성자 본인이 살아있는(미삭제·미숨김) 댓글 본문을 수정. editedAt 기록("(수정됨)" 표시).
export async function editComment(
  id: string,
  actorUserId: string,
  content: string,
): Promise<EditResult> {
  const parsed = parseCommentContent(content);
  if (!parsed.ok) return parsed;
  const c = await prisma.comment.findUnique({
    where: { id },
    select: {
      userId: true,
      deletedAt: true,
      hiddenAt: true,
      feed: { select: { authorId: true } },
      parent: { select: { userId: true } },
    },
  });
  if (!c) return { ok: false, error: "댓글을 찾을 수 없습니다." };
  if (c.deletedAt || c.hiddenAt)
    return { ok: false, error: "수정할 수 없는 댓글입니다." };
  if (c.userId !== actorUserId)
    return { ok: false, error: "수정 권한이 없습니다." };
  // 차단 사이(lib/blocks)면 상대 글·상대 댓글 아래 달아 둔 예전 댓글도 고칠 수 없다 — 차단 뒤 괴롭히는 내용으로
  // 바꿀 수 있었다(상대 화면에선 접혀도 다른 독자에겐 상대 글 아래 그대로 보임).
  for (const other of [c.feed.authorId, c.parent?.userId])
    if (other && (await blockBetween(actorUserId, other)))
      return { ok: false, error: "수정할 수 없는 댓글입니다." };
  await prisma.comment.update({
    where: { id },
    data: { content: parsed.content, editedAt: new Date() },
  });
  return { ok: true, content: parsed.content };
}

export type UserCommentItem = {
  id: string;
  content: string;
  createdAt: string;
  feed: { slug: string; title: string };
};

// 프로필 "최근 댓글"용: 한 회원의 댓글(삭제 제외, 최신순) + 피드 제목/슬러그.
// 프로필 댓글 한 쪽 크기(첫 쪽·더보기 공용).
export const MEMBER_COMMENTS_PAGE_SIZE = 20;

// 쪽 단위(skip·take) — 다음 쪽이 있는지(hasMore)도. 예전엔 최근 20개에서 끝나 예전 댓글을 찾을 길이 없었다.
export async function getCommentsByUser(
  userId: string,
  take = 20,
  skip = 0,
): Promise<{ items: UserCommentItem[]; hasMore: boolean }> {
  const rows = await prisma.comment.findMany({
    // 피드가 회원에게 보이는 글일 때만(비공개·초안·숨김 글의 제목·slug 노출 방지).
    where: {
      userId,
      deletedAt: null,
      hiddenAt: null,
      feed: visibleFeedWhere("member"),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip,
    take: take + 1,
    select: {
      id: true,
      content: true,
      createdAt: true,
      feed: { select: { slug: true, title: true } },
    },
  });
  return {
    items: rows.slice(0, take).map((r) => ({
      id: r.id,
      content: r.content,
      createdAt: r.createdAt.toISOString(),
      feed: { slug: r.feed.slug, title: r.feed.title },
    })),
    hasMore: rows.length > take,
  };
}
