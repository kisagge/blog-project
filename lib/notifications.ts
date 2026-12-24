import "server-only";
import { prisma } from "@/lib/prisma";
import { mentionCandidates } from "@/lib/mention-candidates";
import { sendEach, sendToUser, sendToUsers } from "@/lib/push";
import { getSession } from "@/lib/dal";
import { getAdminUser, findAdminUserId } from "@/lib/admin-user";
import { publishUnread, hasUnreadSubscribers } from "@/lib/events";
import { commentPermalink } from "@/lib/share";
import { pageWindow } from "@/lib/pagination";
import { isMuted, mutedAmong } from "@/lib/mutes";
import { blockBetween, blockedAmong } from "@/lib/blocks";
import { isUniqueViolation } from "@/lib/prisma-errors";
import { swallow } from "@/lib/log";

// 회원 알림 환경설정(종류별 on/off). off면 해당 이벤트는 인앱·푸시 모두 미생성.
export type NotificationPrefs = {
  onReply: boolean;
  onComment: boolean;
  onMention: boolean;
  onFollow: boolean;
  onFollowedPost: boolean;
  onSitePost: boolean;
};

export async function getNotificationPrefs(
  userId: string,
): Promise<NotificationPrefs> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      notifyOnReply: true,
      notifyOnComment: true,
      notifyOnMention: true,
      notifyOnFollow: true,
      notifyOnFollowedPost: true,
      notifyOnSitePost: true,
    },
  });
  return {
    onReply: u?.notifyOnReply ?? true,
    onComment: u?.notifyOnComment ?? true,
    onMention: u?.notifyOnMention ?? true,
    onFollow: u?.notifyOnFollow ?? true,
    onFollowedPost: u?.notifyOnFollowedPost ?? true,
    onSitePost: u?.notifyOnSitePost ?? true,
  };
}

export async function setNotificationPrefs(
  userId: string,
  prefs: NotificationPrefs,
) {
  await prisma.user.update({
    where: { id: userId },
    data: {
      notifyOnReply: prefs.onReply,
      notifyOnComment: prefs.onComment,
      notifyOnMention: prefs.onMention,
      notifyOnFollow: prefs.onFollow,
      notifyOnFollowedPost: prefs.onFollowedPost,
      notifyOnSitePost: prefs.onSitePost,
    },
  });
}

// 받는 사람이 보낸 사람의 알림을 받지 않는지: 숨김(받는 쪽이) 또는 차단 관계(어느 방향이든).
async function silenced(recipientId: string, fromUserId: string) {
  return (
    (await isMuted(recipientId, fromUserId)) ||
    (await blockBetween(recipientId, fromUserId)) !== null
  );
}
async function silencedAmong(recipientIds: string[], fromUserId: string) {
  const [muted, blocked] = await Promise.all([
    mutedAmong(recipientIds, fromUserId),
    blockedAmong(recipientIds, fromUserId),
  ]);
  return new Set([...muted, ...blocked]);
}

export async function createNotification(
  userId: string,
  body: string,
  url?: string,
) {
  const row = await prisma.notification.create({ data: { userId, body, url } });
  // 열린 탭(SSE)에 미읽음 수 즉시 반영.
  publishUnread(userId, await countUnread(userId));
  return row;
}

// 여러 회원에게 동일 알림을 일괄 생성 + 각자 SSE 미읽음 수 반영(N+1 회피).
// createMany는 전부-또는-전무지만 호출부가 fire-and-forget(.catch)라 부분 실패 격리는
// 불필요 — 균일 insert라 부분 실패도 사실상 없음.
async function createNotifications(
  userIds: string[],
  body: string,
  url?: string,
) {
  if (userIds.length === 0) return;
  await prisma.notification.createMany({
    data: userIds.map((userId) => ({ userId, body, url })),
  });
  // 열린 탭(SSE)이 있는 대상만 미읽음 수를 한 번에 집계해 반영 — 예전엔 회원 전원(새 글 알림이면 전 회원)의 안 읽은
  // 알림을 매번 셌다(열린 탭은 몇 개뿐인데).
  const live = userIds.filter(hasUnreadSubscribers);
  if (live.length === 0) return;
  const counts = await prisma.notification.groupBy({
    by: ["userId"],
    where: { userId: { in: live }, readAt: null },
    _count: { _all: true },
  });
  const countMap = new Map(counts.map((c) => [c.userId, c._count._all]));
  for (const userId of live) publishUnread(userId, countMap.get(userId) ?? 0);
}

// ── 알림 묶기 ──
// 읽지 않은 같은 종류·대상(groupKey)의 알림은 한 행으로 합친다 — "철수님 외 2명이 …", "댓글 3개". 갱신되면
// 마지막 사건 시각으로 목록 맨 위에 오고 링크는 가장 최근 사건으로. 읽으면 묶음이 끝나 다음 사건은 새 항목.
// 읽지 않은 묶음은 (받는 사람, groupKey)당 하나(부분 유일 인덱스) — 동시에 온 사건은 낙관적 갱신을 다시 시도해 합친다.
export type GroupState = {
  count: number; // 묶인 사건 수(이번 것 포함)
  actors: number; // 서로 다른 행위자 수(이번 것 포함)
};

const MAX_GROUP_ACTORS = 100; // 행위자 목록 상한(몇 명인지 세는 용도 — 무한히 늘지 않게)
const GROUP_RETRIES = 10;

// 묶음에 사건 하나를 더하고(없으면 새 묶음) 최종 문구를 돌려준다. 미읽음 수 SSE 반영 포함.
async function addToGroup(
  userId: string,
  e: {
    key: string;
    actorId: string;
    url?: string;
    body: (g: GroupState) => string;
  },
): Promise<string> {
  for (let i = 0; i < GROUP_RETRIES; i++) {
    const open = await prisma.notification.findFirst({
      where: { userId, groupKey: e.key, readAt: null },
      select: { id: true, count: true, actorIds: true },
    });
    const actors = new Set<string>(
      open?.actorIds ? (JSON.parse(open.actorIds) as string[]) : [],
    );
    actors.delete(e.actorId);
    actors.add(e.actorId); // 가장 최근 행위자를 목록 끝으로(상한을 넘으면 오래된 쪽부터 버림)
    const count = (open?.count ?? 0) + 1;
    const body = e.body({ count, actors: actors.size });
    const data = {
      body,
      url: e.url ?? null,
      count,
      actorIds: JSON.stringify([...actors].slice(-MAX_GROUP_ACTORS)),
      createdAt: new Date(),
    };
    try {
      if (open) {
        // 읽은 사이·다른 사건이 먼저 더한 경우(count가 바뀜)엔 갱신되지 않음 → 다시 읽고 시도
        const { count: n } = await prisma.notification.updateMany({
          where: { id: open.id, readAt: null, count: open.count },
          data,
        });
        if (n === 0) continue;
      } else {
        await prisma.notification.create({
          data: { userId, groupKey: e.key, ...data },
        });
      }
      publishUnread(userId, await countUnread(userId));
      return body;
    } catch (err) {
      if (!isUniqueViolation(err, "groupKey")) throw err;
      // 동시에 다른 사건이 묶음을 먼저 만들었다 → 다시 읽어 그 묶음에 더한다
    }
  }
  // 경합이 계속되면 묶지 않고 따로 남긴다(알림을 잃지 않게)
  const body = e.body({ count: 1, actors: 1 });
  await createNotification(userId, body, e.url);
  return body;
}

// 묶음 문구: 여러 명이면 "마지막 사람 외 N명", 한 사람이 여러 번이면 repeat(n), 하나면 single.
function groupedText(
  g: GroupState,
  t: {
    many: (others: number) => string;
    repeat: (n: number) => string;
    single: string;
  },
): string {
  if (g.actors > 1) return t.many(g.actors - 1);
  if (g.count > 1) return t.repeat(g.count);
  return t.single;
}

// 묶은 알림 + 같은 묶음의 푸시는 기기에서 교체되도록 tag(쌓이지 않게, 소리·진동은 다시).
async function notifyGrouped(
  userId: string,
  e: Parameters<typeof addToGroup>[1] & { pushTitle: string },
) {
  const body = await addToGroup(userId, e);
  await sendToUser(userId, {
    title: e.pushTitle,
    body,
    url: e.url,
    tag: e.key,
  });
}

export const NOTIFICATION_PAGE_SIZE = 30;

// 알림 센터 한 페이지(최신순) + 전체 개수. 이전 알림도 페이지를 넘겨 볼 수 있다(보존 기간은 lib/retention).
// unreadOnly: 안읽은 것만(알림 센터 "안읽음" 보기 — (userId, readAt) 인덱스).
export async function listNotificationsPage(
  userId: string,
  page: number,
  {
    unreadOnly = false,
    pageSize = NOTIFICATION_PAGE_SIZE,
  }: { unreadOnly?: boolean; pageSize?: number } = {},
) {
  const { skip, take } = pageWindow(page, pageSize);
  const where = { userId, ...(unreadOnly && { readAt: null }) };
  const [items, total] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take,
    }),
    prisma.notification.count({ where }),
  ]);
  return { items, total, pageSize };
}

// 알림 하나 읽음(알림 센터에서 그 알림을 누를 때). 받는 사람 본인 것만 — 바뀌었으면 배지 수 갱신. 처리했으면 true.
// 예전엔 알림 센터에 들어가는 순간 전부 읽음이 돼, 무엇이 새 알림이었는지·나중에 볼 것을 구분할 수 없었다.
export async function markNotificationRead(
  userId: string,
  id: string,
): Promise<boolean> {
  const { count } = await prisma.notification.updateMany({
    where: { id, userId, readAt: null },
    data: { readAt: new Date() },
  });
  if (count) publishUnread(userId, await countUnread(userId));
  return count > 0;
}

export async function countUnread(userId: string): Promise<number> {
  return prisma.notification.count({ where: { userId, readAt: null } });
}

export async function markAllRead(userId: string) {
  await prisma.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  });
  publishUnread(userId, 0); // 다른 열린 탭 배지도 즉시 0
}

// 답글 → 원댓글 작성자에게 인앱 알림 생성 + 푸시(본인 제외). url은 답글로 딥링크.
export async function notifyCommentReply(args: {
  parentId: string;
  commentId: string;
  slug: string;
  fromUserId: string;
  fromNickname: string;
  content: string;
}) {
  const parent = await prisma.comment.findUnique({
    where: { id: args.parentId },
    select: { userId: true, user: { select: { notifyOnReply: true } } },
  });
  if (!parent || parent.userId === args.fromUserId) return;
  if (!parent.user.notifyOnReply) return; // 수신자가 답글 알림을 끔
  if (await silenced(parent.userId, args.fromUserId)) return; // 수신자가 보낸 회원을 숨김
  const name = args.fromNickname;
  await notifyGrouped(parent.userId, {
    key: `reply:${args.parentId}`,
    actorId: args.fromUserId,
    url: commentPermalink(args.slug, args.commentId),
    pushTitle: "새 답글",
    body: (g) =>
      groupedText(g, {
        many: (n) => `${name}님 외 ${n}명이 회원님의 댓글에 답글을 남겼습니다.`,
        repeat: (n) => `${name}님이 회원님의 댓글에 답글 ${n}개를 남겼습니다.`,
        single: `${name}님이 회원님의 댓글에 답글을 남겼습니다.`,
      }),
  });
}

// 팔로우 → 팔로우당한 회원에게 알림 + 푸시. 수신자가 팔로우 알림을 끄면 미생성.
// url은 팔로워 프로필로 딥링크. (followUser가 신규 생성 시에만 호출.)
export async function notifyFollow(args: {
  followingId: string;
  fromUserId: string;
  fromNickname: string;
}) {
  const target = await prisma.user.findUnique({
    where: { id: args.followingId },
    select: { notifyOnFollow: true },
  });
  if (!target || !target.notifyOnFollow) return;
  if (await silenced(args.followingId, args.fromUserId)) return;
  const name = args.fromNickname;
  const single = `${name}님이 회원님을 팔로우했습니다.`;
  await notifyGrouped(args.followingId, {
    key: "follow",
    actorId: args.fromUserId,
    url: `/u/${args.fromUserId}`, // 가장 최근 팔로워 프로필
    pushTitle: "새 팔로워",
    body: (g) =>
      groupedText(g, {
        many: (n) => `${name}님 외 ${n}명이 회원님을 팔로우했습니다.`,
        repeat: () => single, // 같은 회원이 팔로우를 끊었다 다시 함 — 한 번으로
        single,
      }),
  });
}

// 알림 문구에 넣는 글 제목 최대 길이(넘으면 말줄임) — 알림 목록·푸시 한 줄에 맞게.
const POST_TITLE_MAX = 30;

// 회원 글이 새로 게시됨 → 작성자를 팔로우하는 승인 회원(설정 켠 사람)에게 인앱 + 푸시. url은 글.
// 게시 상태·숨김을 다시 확인(호출과 발송 사이에 내려간 글 제외), 관리자 글(작성자 없음)은 팔로우 대상이 아니라 제외.
// 수신자 수와 무관하게 상수 쿼리(일괄 생성·일괄 푸시).
export async function notifyFollowersNewPost(feedId: string) {
  const feed = await prisma.feed.findUnique({
    where: { id: feedId },
    select: {
      slug: true,
      title: true,
      status: true,
      hiddenAt: true,
      authorId: true,
      author: { select: { nickname: true } },
    },
  });
  if (!feed?.authorId || !feed.author) return;
  if (feed.status !== "published" || feed.hiddenAt) return;
  // 글마다 한 번만 — 알림 시각(announcedAt)을 조건부로 먼저 기록한 쪽만 보낸다. 게시 취소 후 다시 게시하거나
  // 같은 글을 동시에 게시해도 팔로워에게 또 가지 않는다(관리자 글의 블로그 새 글 알림과 같은 열).
  const { count: claimed } = await prisma.feed.updateMany({
    where: { id: feedId, announcedAt: null },
    data: { announcedAt: new Date() },
  });
  if (claimed === 0) return;
  const follows = await prisma.follow.findMany({
    where: {
      followingId: feed.authorId,
      follower: { status: "approved", notifyOnFollowedPost: true },
    },
    select: { followerId: true },
  });
  const muted = await silencedAmong(
    follows.map((f) => f.followerId),
    feed.authorId,
  );
  const targets = follows
    .map((f) => f.followerId)
    .filter((id) => !muted.has(id)); // 팔로우해도 숨긴 회원의 새 글 알림은 받지 않음
  if (targets.length === 0) return;
  const title =
    feed.title.length > POST_TITLE_MAX
      ? `${feed.title.slice(0, POST_TITLE_MAX)}…`
      : feed.title;
  const body = `${feed.author.nickname}님이 새 글을 올렸습니다: '${title}'`;
  const url = `/feed/${feed.slug}`;
  await createNotifications(targets, body, url);
  await sendToUsers(targets, { title: "팔로우한 회원의 새 글", body, url });
}

// 블로그 새 글(관리자 글) → 설정을 켠 승인 회원에게 인앱 + 푸시. 회원은 관리자를 팔로우할 수 없고 팔로우 알림은
// 회원 글만이라, 블로그 주인이 새 글을 올려도 회원에게 알릴 방법이 없었다.
// 바로 게시·예약 발행·초안에서 게시·지금 게시 등 어느 경로든, 게시돼 회원이 볼 수 있게 된(게시·미숨김·공개/회원공개)
// 관리자 글 중 아직 알리지 않은 것(announcedAt null)을 찾아 글마다 정확히 한 번 알린다 — 알림 시각을 조건부로
// 먼저 기록해(동시 호출 중 하나만 성공) 경로가 겹쳐도 두 번 가지 않고, 이미 알린 글은 수정·재게시해도 다시 가지 않는다.
// 받는 사람 수와 무관한 상수 쿼리(일괄 생성·일괄 푸시). 알린 글 수.
// 프로세스 안에서 한 번에 하나만(게시 경로·예약 발행이 겹쳐도) — 단일 컨테이너 전제. 그래서 알림을 먼저
// 만들고 그다음에 보냄 기록을 남길 수 있다: 예전엔 기록을 먼저 해, 그 뒤 알림 생성이 실패하면(DB 오류·재기동)
// 그 글은 "이미 알림"으로 남아 영영 다시 시도되지 않았다. 지금은 실패하면 기록이 없어 다음 호출(예약 발행 주기)이 다시.
// 푸시는 기록 뒤 — 푸시가 실패해도 인앱 알림이 중복되지 않는다.
const announceChain = globalThis as unknown as {
  __announceChain?: Promise<unknown>;
};
export function announceSitePosts(): Promise<number> {
  const run = (announceChain.__announceChain ?? Promise.resolve()).then(
    announceSitePostsNow,
    announceSitePostsNow,
  );
  announceChain.__announceChain = run.catch(() => {});
  return run;
}

async function announceSitePostsNow(): Promise<number> {
  const due = await prisma.feed.findMany({
    where: {
      authorId: null,
      status: "published",
      hiddenAt: null,
      visibility: { in: ["public", "members"] },
      announcedAt: null,
    },
    select: { id: true, slug: true, title: true },
    orderBy: { publishedAt: "asc" },
  });
  if (due.length === 0) return 0;
  // 받을 회원은 글마다 같으니 한 번만 조회.
  const targets = (
    await prisma.user.findMany({
      where: { role: "member", status: "approved", notifyOnSitePost: true },
      select: { id: true },
    })
  ).map((u) => u.id);
  let announced = 0;
  for (const feed of due) {
    const title =
      feed.title.length > POST_TITLE_MAX
        ? `${feed.title.slice(0, POST_TITLE_MAX)}…`
        : feed.title;
    const body = `새 글: '${title}'`;
    const url = `/feed/${feed.slug}`;
    if (targets.length) await createNotifications(targets, body, url);
    await prisma.feed.update({
      where: { id: feed.id },
      data: { announcedAt: new Date() },
    });
    announced++;
    if (targets.length)
      await sendToUsers(targets, { title: "블로그 새 글", body, url });
  }
  return announced;
}

// 게시 경로에서 부르는 fire-and-forget(알림 실패가 게시를 막지 않게).
export function announceSitePostsLater(): void {
  void announceSitePosts().catch(swallow("notify:site-post"));
}

// 최상위 댓글 → 글 주인에게 알림. 회원 글이면 작성자(authorId), 관리자 글이면 예약 관리자.
// 본인 댓글이면 제외. url은 댓글로 딥링크.
export async function notifyFeedComment(args: {
  feedId: string;
  commentId: string;
  slug: string;
  fromUserId: string;
  fromNickname: string;
}) {
  const feed = await prisma.feed.findUnique({
    where: { id: args.feedId },
    select: { title: true, authorId: true },
  });
  const ownerId = feed?.authorId ?? (await getAdminUser()).id;
  if (ownerId === args.fromUserId) return;
  // 글 주인이 '내 글 댓글' 알림을 껐으면 미생성(admin 예약 User는 기본 true).
  const owner = await prisma.user.findUnique({
    where: { id: ownerId },
    select: { notifyOnComment: true },
  });
  if (!owner?.notifyOnComment) return;
  if (await silenced(ownerId, args.fromUserId)) return;
  const name = args.fromNickname;
  const title = feed?.title ?? "글";
  await notifyGrouped(ownerId, {
    key: `comment:${args.feedId}`,
    actorId: args.fromUserId,
    url: commentPermalink(args.slug, args.commentId),
    pushTitle: "새 댓글",
    body: (g) =>
      groupedText(g, {
        many: (n) => `${name}님 외 ${n}명이 '${title}'에 댓글을 남겼습니다.`,
        repeat: (n) => `${name}님이 '${title}'에 댓글 ${n}개를 남겼습니다.`,
        single: `${name}님이 '${title}'에 댓글을 남겼습니다.`,
      }),
  });
}

// 댓글 본문의 @닉네임 멘션 → 멘션된 승인 회원에게 인앱+푸시.
// 닉네임은 DB 유일 제약 없음 + 공백·구두점 허용이라 정규식 파싱이 어려워,
// 각 "@" 위치에서 그 뒤에 이어지는 닉네임 중 **가장 긴 것** 하나만 멘션으로 본다.
// 뒤에 조사·존칭이 붙어도 잡히고("@철수님" → 철수), 다른 닉네임의 접두인 닉네임이 과매칭되지 않는다
// ("@Kimchi"가 Kim에게 가지 않음). 예전엔 content.includes("@닉네임")이라 접두 닉네임이 함께 알림을 받았다.
export const MAX_MENTIONS = 10; // 댓글 하나로 알릴 수 있는 인원(멘션 남발 방지)

export function pickMentioned<T extends { id: string; nickname: string }>(
  content: string,
  members: T[],
): T[] {
  const picked: T[] = [];
  const seen = new Set<string>();
  for (let i = content.indexOf("@"); i >= 0; i = content.indexOf("@", i + 1)) {
    let best: T | undefined;
    for (const mb of members)
      if (
        mb.nickname &&
        content.startsWith(mb.nickname, i + 1) &&
        (!best || mb.nickname.length > best.nickname.length)
      )
        best = mb;
    if (best && !seen.has(best.id)) {
      seen.add(best.id);
      picked.push(best);
    }
  }
  return picked;
}

export async function notifyCommentMention(args: {
  content: string;
  commentId: string;
  slug: string;
  fromUserId: string;
  fromNickname: string;
}) {
  // 멘션될 수 있는 닉네임(각 "@" 뒤 접두)과 일치하는 회원만 읽는다 — 회원 전체를 읽지 않게.
  const candidates = mentionCandidates(args.content);
  if (candidates.length === 0) return;
  const members = await prisma.user.findMany({
    where: { role: "member", status: "approved", nickname: { in: candidates } },
    select: { id: true, nickname: true, notifyOnMention: true },
  });
  const url = commentPermalink(args.slug, args.commentId);
  const name = args.fromNickname;
  // 멘션 대상(본인·off·미멘션·보낸 회원을 숨긴 회원 제외). 받는 사람마다 같은 글에서 받은 멘션끼리 묶는다(최대 MAX_MENTIONS명).
  let targets = pickMentioned(args.content, members)
    .filter((mb) => mb.id !== args.fromUserId && mb.notifyOnMention)
    .slice(0, MAX_MENTIONS)
    .map((mb) => mb.id);
  const muted = await silencedAmong(targets, args.fromUserId);
  targets = targets.filter((id) => !muted.has(id));
  // 묶음 갱신은 받는 사람마다(최대 MAX_MENTIONS명), 푸시는 구독 조회 한 번으로 각자의 문구를.
  const pushes = [];
  for (const userId of targets) {
    const key = `mention:${args.slug}`;
    const body = await addToGroup(userId, {
      key,
      actorId: args.fromUserId,
      url,
      body: (g) =>
        groupedText(g, {
          many: (n) => `${name}님 외 ${n}명이 회원님을 멘션했습니다.`,
          repeat: (n) => `${name}님이 회원님을 ${n}번 멘션했습니다.`,
          single: `${name}님이 회원님을 멘션했습니다.`,
        }),
    });
    pushes.push({ userId, payload: { title: "멘션", body, url, tag: key } });
  }
  await sendEach(pushes);
}

// 새 신고 접수 → 예약 관리자에게 인앱 알림 + 푸시. 신고 큐로 딥링크.
// 신고 처리 결과 → 회원 작성자에게. 숨긴 글은 작성자도 열 수 없어 링크 없음,
// 댓글은 글에서 해당 댓글 위치로(가려진 댓글 자리 표시).
export async function notifyContentModeration(args: {
  userId: string;
  targetType: "comment" | "feed";
  targetId: string;
  slug: string;
  hidden: boolean;
}) {
  const what = args.targetType === "comment" ? "댓글이" : "글이";
  const body = args.hidden
    ? `회원님의 ${what} 신고 검토 후 가려졌습니다.`
    : `회원님의 ${what} 다시 공개되었습니다.`;
  const url =
    args.targetType === "comment"
      ? `/feed/${args.slug}?c=${args.targetId}`
      : args.hidden
        ? null
        : `/feed/${args.slug}`;
  await createNotification(args.userId, body, url ?? undefined);
}

// 신고 처리 결과 → 신고한 회원들에게(인앱). 예전엔 신고하고 나면 아무 소식이 없어 처리됐는지 알 수 없었다.
// 승인 회원에게만(차단·탈퇴 회원 제외). 링크 없음 — 가린 글은 열 수 없고, 기각은 원래 보던 곳이라 굳이 보내지 않는다.
// 작성자가 누구인지·어떤 조치를 받았는지 등은 알리지 않는다.
// hidden: 가림(프로필은 초기화) / false: 기각.
export async function notifyReportersResult(args: {
  reporterIds: string[];
  targetType: "comment" | "feed" | "user";
  hidden: boolean;
}) {
  if (args.reporterIds.length === 0) return;
  const recipients = await prisma.user.findMany({
    where: { id: { in: [...new Set(args.reporterIds)] }, status: "approved" },
    select: { id: true },
  });
  const what = { comment: "댓글", feed: "글", user: "프로필" }[args.targetType];
  const done = args.targetType === "user" ? "초기화되었습니다" : "가려졌습니다";
  const body = args.hidden
    ? `신고하신 ${what}이 검토 후 ${done}. 신고해 주셔서 감사합니다.`
    : `신고하신 ${what}을 검토했지만 운영 원칙 위반으로 보기 어려워 그대로 둡니다.`;
  await createNotifications(
    recipients.map((u) => u.id),
    body,
  );
}

// 신고된 프로필을 관리자가 초기화했을 때 그 회원에게(내 정보로 — 다시 설정할 수 있게).
export async function notifyProfileReset(userId: string) {
  await createNotification(
    userId,
    "회원님의 프로필(닉네임·소개·사진)이 신고 검토 후 초기화되었습니다. 내 정보에서 다시 설정할 수 있습니다.",
    "/account",
  );
}

// 새 가입 신청 → 관리자에게(승인 대기 목록으로). 인앱 + 웹 푸시.
export async function notifyAdminSignup(nickname: string) {
  const adminId = (await getAdminUser()).id;
  await notifyGrouped(adminId, {
    key: "signup",
    actorId: nickname, // 신청자(행이 아직 확정 전일 수 있어 닉네임으로 구분)
    url: "/admin/members/pending",
    pushTitle: "새 가입 신청",
    body: (g) =>
      g.actors > 1
        ? `새 가입 신청: ${nickname} 외 ${g.actors - 1}명`
        : `새 가입 신청: ${nickname}`,
  });
}

export async function notifyAdminReport(args: {
  targetType: "comment" | "feed" | "user";
}) {
  const adminId = (await getAdminUser()).id;
  const what = { comment: "댓글", feed: "글", user: "프로필" }[args.targetType];
  await notifyGrouped(adminId, {
    key: "report",
    actorId: crypto.randomUUID(), // 신고자는 알리지 않음 — 건수만
    url: "/admin/reports",
    pushTitle: "새 신고",
    body: (g) =>
      g.count > 1
        ? `새 신고 ${g.count}건이 접수되었습니다.`
        : `새 ${what} 신고가 접수되었습니다.`,
  });
}

// 알림 수신자 id: 회원은 본인, 관리자는 예약 관리자 User. 없으면 null.
export async function notificationRecipientId(): Promise<string | null> {
  const s = await getSession();
  if (s?.role === "member") return s.userId;
  if (s?.role === "admin") return findAdminUserId();
  return null;
}
