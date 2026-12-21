import "server-only";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { kstDayOf } from "@/lib/kst";
import { parseTags, setFeedTags } from "@/lib/tags";
import { bodyChanged } from "@/lib/feed-dates";
import { FEED_LATEST_ORDER, safeSkip } from "@/lib/feeds";
import { sliceHasMore } from "@/lib/pagination";
import type { ValueResult } from "@/lib/result";
import { notifyFollowersNewPost } from "@/lib/notifications";
import { swallow } from "@/lib/log";
import { closeReportsFor } from "@/lib/reports";
import { checkMemberImages } from "@/lib/member-images";

// 회원 글 가드.
export const DRAFT_LIMIT = 3; // 회원당 동시 임시저장 최대 개수
export const DAILY_PUBLISH_LIMIT = 5; // 회원당 하루 게시 개수

// 제목 기반 slug + 짧은 난수(충돌·악용 방지). 한글 제목은 ascii가 비어 "post-..."가 된다.
function genSlug(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30);
  return `${base || "post"}-${randomUUID().replace(/-/g, "").slice(0, 8)}`;
}

export async function countMyDrafts(userId: string): Promise<number> {
  return prisma.feed.count({ where: { authorId: userId, status: "draft" } });
}

// 하루 게시 자리 확보: 오늘(KST) 게시 횟수를 한도 안에서만 1 올린다 — 조건부 증가 한 문장이라 동시 요청에도
// 한도를 넘지 않고, 사건 기록이라 글을 지워도 줄지 않는다(지우고 다시 올리기로 우회 불가). 확보했으면 그 날짜, 아니면 null.
async function claimPublishSlot(userId: string): Promise<string | null> {
  const day = kstDayOf(new Date());
  const claimed = await prisma.$executeRaw`
    INSERT INTO "PublishQuota" ("userId", "day", "count") VALUES (${userId}, ${day}, 1)
    ON CONFLICT ("userId", "day") DO UPDATE SET "count" = "count" + 1
    WHERE "count" < ${DAILY_PUBLISH_LIMIT}`;
  return claimed === 1 ? day : null;
}

// 게시 저장이 실패하면 확보한 자리를 돌려준다(실패한 시도가 한도를 깎지 않게).
async function releasePublishSlot(userId: string, day: string) {
  await prisma.publishQuota.updateMany({
    where: { userId, day, count: { gt: 0 } },
    data: { count: { decrement: 1 } },
  });
}

const DAILY_LIMIT_MESSAGE = `하루에 ${DAILY_PUBLISH_LIMIT}개까지만 게시할 수 있습니다. 내일 다시 시도해 주세요.`;

// 자리를 확보한 뒤 게시 저장. 저장이 실패하면 자리를 돌려주고 오류를 그대로 던진다.
async function withPublishSlot<T>(
  userId: string,
  save: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  const day = await claimPublishSlot(userId);
  if (!day) return { ok: false, error: DAILY_LIMIT_MESSAGE };
  try {
    return { ok: true, value: await save() };
  } catch (e) {
    await releasePublishSlot(userId, day);
    throw e;
  }
}

export async function listMyDrafts(userId: string) {
  return prisma.feed.findMany({
    where: { authorId: userId, status: "draft" },
    orderBy: { updatedAt: "desc" },
    select: { id: true, title: true, updatedAt: true },
  });
}

export async function listMyPosts(userId: string) {
  return prisma.feed.findMany({
    where: { authorId: userId, status: "published" },
    orderBy: FEED_LATEST_ORDER,
    select: {
      id: true,
      slug: true,
      title: true,
      viewCount: true,
      publishedAt: true,
      hiddenAt: true, // 신고로 가려진 글은 목록에서 링크 대신 "가려짐"(상세는 작성자도 열 수 없음)
    },
  });
}

export const MEMBER_POSTS_PAGE_SIZE = 20;

// 공개 프로필용: 임의 작성자의 게시(회원공개) 글을 쪽마다(더보기). 본인 확인 없음(공개 읽기).
// 예전엔 작성 글 전부를 한 번에 읽었다. total은 제목 옆 글 수.
export async function listMemberPosts(
  authorId: string,
  skip = 0,
  take = MEMBER_POSTS_PAGE_SIZE,
) {
  const where = {
    authorId,
    status: "published",
    visibility: "members",
    hiddenAt: null, // 신고로 가려진 글 제외
  };
  const [rows, total] = await Promise.all([
    prisma.feed.findMany({
      where,
      orderBy: FEED_LATEST_ORDER,
      skip: safeSkip(skip),
      take: take + 1,
      select: {
        id: true,
        slug: true,
        title: true,
        viewCount: true,
        publishedAt: true,
      },
    }),
    prisma.feed.count({ where }),
  ]);
  return { ...sliceHasMore(rows, take), total };
}

// 편집용 단건(본인 글만). 없거나 타인 글이면 null.
export async function getMyPost(userId: string, id: string) {
  return prisma.feed.findFirst({
    where: { id, authorId: userId },
    select: {
      id: true,
      title: true,
      content: true,
      status: true,
      slug: true,
      hiddenAt: true,
      feedTags: { select: { tag: { select: { name: true } } } },
    },
  });
}

type Input = { title: string; content: string; tags?: string };

const NOT_FOUND = "글을 찾을 수 없습니다.";
// 신고로 가려진 글은 작성자가 고칠 수 없다 — 고쳐서 다시 판단을 받으려는 우회를 막는다(관리자가 해제할 때까지).
export const HIDDEN_POST_ERROR =
  "신고 검토로 가려진 글은 수정할 수 없습니다. 관리자가 해제하면 다시 수정할 수 있어요.";

// 본인 글 1건(남의 글·없는 id는 null — 존재 여부를 구분해 드러내지 않음).
function findOwnPost(userId: string, id: string) {
  return prisma.feed.findFirst({
    where: { id, authorId: userId },
    select: {
      id: true,
      slug: true,
      status: true,
      title: true,
      content: true,
      hiddenAt: true,
      publishedAt: true, // 임시저장인데 있으면 한 번 게시됐다가 내린 글(게시 취소)
    },
  });
}

type Db = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

// 태그 입력(콤마 구분 원본)으로 글의 태그를 통째로 교체. db를 넘기면 그 트랜잭션 안에서.
function replaceTags(feedId: string, raw?: string, db?: Db) {
  return setFeedTags(feedId, parseTags(raw ?? ""), db);
}

// 회원 글 신규 생성(회원공개 고정, slug 자동). 게시면 publishedAt 기록. 글·태그를 함께(트랜잭션 안에서 호출).
async function createMemberFeed(
  tx: Db,
  userId: string,
  input: Input,
  status: "draft" | "published",
) {
  const feed = await tx.feed.create({
    data: {
      slug: genSlug(input.title),
      title: input.title,
      content: input.content,
      visibility: "members",
      status,
      authorId: userId,
      ...(status === "published" && { publishedAt: new Date() }),
    },
  });
  await replaceTags(feed.id, input.tags, tx);
  return feed;
}

const PUBLISHED_DRAFT_ERROR =
  "게시된 글은 임시저장할 수 없습니다. '저장'으로 수정해 주세요.";

// 임시저장 저장: id 있으면 본인 draft 갱신, 없으면 신규(한도 검사).
export async function saveDraft(
  userId: string,
  input: Input & { id?: string },
): Promise<ValueResult<{ id: string }>> {
  const imageError = await checkMemberImages(userId, input.content);
  if (imageError) return { ok: false, error: imageError };
  if (input.id) {
    const row = await findOwnPost(userId, input.id);
    if (!row) return { ok: false, error: NOT_FOUND };
    if (row.hiddenAt) return { ok: false, error: HIDDEN_POST_ERROR };
    // 게시된 글을 임시저장 경로로 고치면 수정 표시(editedAt) 없이 바뀌었다 — 게시 글 수정은 게시(저장)로만.
    if (row.status !== "draft")
      return {
        ok: false,
        error: PUBLISHED_DRAFT_ERROR,
      };
    // 확인한 상태(내 임시저장·숨김 아님)일 때만 쓴다 — 그사이 숨겨지거나 게시됐으면 0행(확인 후 쓰기 경합).
    const next = { title: input.title, content: input.content };
    // 게시했다가 내린 글(게시일이 남은 임시저장)을 고치면 수정 시각 — 다시 게시했을 때 "수정됨"이 보이게.
    // (예전엔 게시 취소 → 임시저장에서 수정 → 다시 게시로 표시 없이 바꿀 수 있었다.)
    const edited = row.publishedAt && bodyChanged(row, next);
    const { count } = await prisma.feed.updateMany({
      where: { id: row.id, authorId: userId, status: "draft", hiddenAt: null },
      data: edited ? { ...next, editedAt: new Date() } : next,
    });
    if (count === 0) {
      const r = await lostRace(userId, row.id);
      return r.ok ? { ok: false, error: PUBLISHED_DRAFT_ERROR } : r;
    }
    await replaceTags(row.id, input.tags);
    return { ok: true, value: { id: row.id } };
  }
  // 개수 확인과 생성을 한 트랜잭션으로 — 이 DB에선 트랜잭션이 하나씩 실행돼 동시 요청도 한도를 넘지 못한다
  // (예전엔 확인 후 생성이라 동시에 보내면 모두 통과).
  const feed = await prisma.$transaction(async (tx) => {
    const drafts = await tx.feed.count({
      where: { authorId: userId, status: "draft" },
    });
    if (drafts >= DRAFT_LIMIT) return null;
    return createMemberFeed(tx, userId, input, "draft");
  });
  if (!feed)
    return {
      ok: false,
      error: `임시저장은 최대 ${DRAFT_LIMIT}개까지 가능합니다. 기존 임시저장을 게시하거나 삭제해 주세요.`,
    };
  return { ok: true, value: { id: feed.id } };
}

// 게시(회원공개). 세 갈래:
// - 이미 게시된 글 수정: 하루 제한 미적용, 제목·본문이 실제로 바뀐 경우에만 수정 시각 기록(태그만 변경은 제외)
// - 임시저장 → 게시: 하루 게시 자리 확보(PublishQuota) + publishedAt 기록
// - 신규 바로 게시: 하루 게시 자리 확보 + publishedAt 기록
// 저장이 실패하면 확보한 자리를 돌려준다. 이미 게시된 글을 지워도 자리는 돌아오지 않는다.
export async function publishPost(
  userId: string,
  input: Input & { id?: string },
): Promise<ValueResult<{ slug: string }>> {
  // 이미지는 본인 업로드만(lib/member-images) — 하루 게시 자리를 쓰기 전에 거른다.
  const imageError = await checkMemberImages(userId, input.content);
  if (imageError) return { ok: false, error: imageError };
  if (!input.id) {
    const res = await withPublishSlot(userId, () =>
      prisma.$transaction((tx) =>
        createMemberFeed(tx, userId, input, "published"),
      ),
    );
    if (!res.ok) return res;
    notifyNewPost(res.value.id);
    return { ok: true, value: { slug: res.value.slug } };
  }
  const row = await findOwnPost(userId, input.id);
  if (!row) return { ok: false, error: NOT_FOUND };
  if (row.hiddenAt) return { ok: false, error: HIDDEN_POST_ERROR };
  const next = { title: input.title, content: input.content };
  // 쓰기는 확인한 상태일 때만(조건부 한 문장) — 확인과 쓰기 사이에 관리자가 숨기거나, 같은 임시저장을
  // 동시에 두 번 게시하면 예전엔 그대로 덮어써 숨김을 우회하거나 하루 게시 자리·팔로워 알림이 두 번 쓰였다.
  const live = { id: row.id, authorId: userId, hiddenAt: null };
  if (row.status === "published") {
    const { count } = await prisma.feed.updateMany({
      where: { ...live, status: "published" },
      data: bodyChanged(row, next) ? { ...next, editedAt: new Date() } : next,
    });
    if (count === 0) return asPublished(await lostRace(userId, row.id));
  } else {
    let raced = false;
    const res = await withPublishSlot(userId, async () => {
      // 게시 취소했던 글은 원래 게시일 그대로(새 글처럼 맨 위로 올라가지 않게), 바뀌었으면 수정 시각.
      // 처음 게시하는 임시저장은 지금 시각이 게시일.
      const data = row.publishedAt
        ? {
            ...next,
            status: "published",
            ...(bodyChanged(row, next) && { editedAt: new Date() }),
          }
        : { ...next, status: "published", publishedAt: new Date() };
      const { count } = await prisma.feed.updateMany({
        where: { ...live, status: "draft" },
        data,
      });
      // 게시하지 못했으면 던진다 — withPublishSlot이 확보한 자리를 돌려주고 다시 던지면 아래에서 받는다.
      if (count === 0) {
        raced = true;
        throw new Error("lost-race");
      }
    }).catch((e) => {
      if (raced) return null;
      throw e;
    });
    if (res === null) return asPublished(await lostRace(userId, row.id));
    if (!res.ok) return res;
    notifyNewPost(row.id);
  }
  await replaceTags(row.id, input.tags);
  return { ok: true, value: { slug: row.slug } };
}

// 조건부 쓰기가 0행일 때(확인과 쓰기 사이에 글이 바뀜) 지금 상태로 결과를 정한다.
// 숨겨졌으면 숨김 오류, 이미 게시됐으면(같은 글을 동시에 두 번 게시) 그 글 주소로 성공 — 알림·자리는 먼저 끝난 쪽만.
async function lostRace(
  userId: string,
  id: string,
): Promise<
  | { ok: false; error: string }
  | { ok: true; value: { id: string; slug: string } }
> {
  const now = await findOwnPost(userId, id);
  if (!now) return { ok: false, error: NOT_FOUND };
  if (now.hiddenAt) return { ok: false, error: HIDDEN_POST_ERROR };
  if (now.status === "published")
    return { ok: true, value: { id: now.id, slug: now.slug } };
  return {
    ok: false,
    error: "글이 다른 곳에서 바뀌었습니다. 다시 시도해 주세요.",
  };
}

function asPublished(
  r: Awaited<ReturnType<typeof lostRace>>,
): ValueResult<{ slug: string }> {
  return r.ok ? { ok: true, value: { slug: r.value.slug } } : r;
}

// 새로 게시된 글을 팔로워에게 알림(fire-and-forget — 알림 실패가 게시를 막지 않게). 수정 게시는 호출 안 함.
function notifyNewPost(feedId: string) {
  void notifyFollowersNewPost(feedId).catch(swallow("notify:followed-post"));
}

// 게시 취소: 게시한 글을 다시 임시저장으로(다른 회원에게 안 보임, 댓글·반응은 남는다, 게시일은 유지). 예전엔 내리려면 삭제밖에
// 없어 댓글까지 사라졌다. 임시저장 개수 한도 안에서만, 확인과 쓰기를 한 트랜잭션·조건부 한 문장으로(가려진 글·남의 글·
// 이미 초안이면 0행). 다시 게시하면 하루 게시 자리를 새로 쓰고, 팔로워 알림은 다시 가지 않는다(announcedAt).
export async function unpublishPost(
  userId: string,
  id: string,
): Promise<ValueResult<{ id: string }>> {
  const res = await prisma.$transaction(async (tx) => {
    const drafts = await tx.feed.count({
      where: { authorId: userId, status: "draft" },
    });
    if (drafts >= DRAFT_LIMIT) return "full" as const;
    const { count } = await tx.feed.updateMany({
      where: { id, authorId: userId, status: "published", hiddenAt: null },
      // 게시일은 남긴다 — 한 번 게시된 글 표시(다시 게시해도 원래 자리·날짜로, 수정은 수정 표시로).
      data: { status: "draft" },
    });
    return count === 1 ? ("ok" as const) : ("no" as const);
  });
  if (res === "ok") return { ok: true, value: { id } };
  if (res === "full")
    return {
      ok: false,
      error: `임시저장은 최대 ${DRAFT_LIMIT}개까지 가능합니다. 기존 임시저장을 게시하거나 삭제한 뒤 다시 시도해 주세요.`,
    };
  const now = await findOwnPost(userId, id);
  if (now?.hiddenAt) return { ok: false, error: HIDDEN_POST_ERROR };
  return { ok: false, error: NOT_FOUND };
}

// 본인 글 삭제(draft·published 공용).
export async function deleteMyPost(
  userId: string,
  id: string,
): Promise<ValueResult<undefined>> {
  const row = await findOwnPost(userId, id);
  if (!row) return { ok: false, error: NOT_FOUND };
  // 글과 함께 지워지는 댓글(Cascade)의 대기 신고도 닫는다 — 대상이 없어 처리할 수 없으니.
  const commentIds = (
    await prisma.comment.findMany({
      where: { feedId: row.id },
      select: { id: true },
    })
  ).map((c) => c.id);
  await prisma.feed.delete({ where: { id: row.id } });
  await closeReportsFor("feed", [row.id]);
  await closeReportsFor("comment", commentIds);
  return { ok: true, value: undefined };
}
