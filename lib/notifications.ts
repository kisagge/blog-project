import "server-only";
import { prisma } from "@/lib/prisma";
import { sendToUser, sendToUsers } from "@/lib/push";
import { getSession } from "@/lib/dal";
import { ensureAdminUser, findAdminUserId } from "@/lib/admin-user";
import { publishUnread } from "@/lib/events";
import { commentPermalink } from "@/lib/share";
import { pageWindow } from "@/lib/pagination";
import { isMuted, mutedAmong } from "@/lib/mutes";

// 회원 알림 환경설정(종류별 on/off). off면 해당 이벤트는 인앱·푸시 모두 미생성.
export type NotificationPrefs = {
  onReply: boolean;
  onComment: boolean;
  onMention: boolean;
  onFollow: boolean;
  onFollowedPost: boolean;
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
    },
  });
  return {
    onReply: u?.notifyOnReply ?? true,
    onComment: u?.notifyOnComment ?? true,
    onMention: u?.notifyOnMention ?? true,
    onFollow: u?.notifyOnFollow ?? true,
    onFollowedPost: u?.notifyOnFollowedPost ?? true,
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
    },
  });
}

export async function createNotification(
  userId: string,
  body: string,
  url?: string,
) {
  await prisma.notification.create({ data: { userId, body, url } });
  // 열린 탭(SSE)에 미읽음 수 즉시 반영.
  publishUnread(userId, await countUnread(userId));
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
  // 대상별 미읽음 수를 한 번에 집계해 각 열린 탭(SSE)에 반영.
  const counts = await prisma.notification.groupBy({
    by: ["userId"],
    where: { userId: { in: userIds }, readAt: null },
    _count: { _all: true },
  });
  const countMap = new Map(counts.map((c) => [c.userId, c._count._all]));
  for (const userId of userIds)
    publishUnread(userId, countMap.get(userId) ?? 0);
}

export const NOTIFICATION_PAGE_SIZE = 30;

// 알림 센터 한 페이지(최신순) + 전체 개수. 이전 알림도 페이지를 넘겨 볼 수 있다(보존 기간은 lib/retention).
export async function listNotificationsPage(
  userId: string,
  page: number,
  pageSize = NOTIFICATION_PAGE_SIZE,
) {
  const { skip, take } = pageWindow(page, pageSize);
  const [items, total] = await Promise.all([
    prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      skip,
      take,
    }),
    prisma.notification.count({ where: { userId } }),
  ]);
  return { items, total, pageSize };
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
  if (await isMuted(parent.userId, args.fromUserId)) return; // 수신자가 보낸 회원을 숨김
  const body = `${args.fromNickname}님이 회원님의 댓글에 답글을 남겼습니다.`;
  const url = commentPermalink(args.slug, args.commentId);
  await createNotification(parent.userId, body, url);
  await sendToUser(parent.userId, { title: "새 답글", body, url });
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
  if (await isMuted(args.followingId, args.fromUserId)) return;
  const body = `${args.fromNickname}님이 회원님을 팔로우했습니다.`;
  const url = `/u/${args.fromUserId}`;
  await createNotification(args.followingId, body, url);
  await sendToUser(args.followingId, { title: "새 팔로워", body, url });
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
  const follows = await prisma.follow.findMany({
    where: {
      followingId: feed.authorId,
      follower: { status: "approved", notifyOnFollowedPost: true },
    },
    select: { followerId: true },
  });
  const muted = await mutedAmong(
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
  const ownerId = feed?.authorId ?? (await ensureAdminUser()).id;
  if (ownerId === args.fromUserId) return;
  // 글 주인이 '내 글 댓글' 알림을 껐으면 미생성(admin 예약 User는 기본 true).
  const owner = await prisma.user.findUnique({
    where: { id: ownerId },
    select: { notifyOnComment: true },
  });
  if (!owner?.notifyOnComment) return;
  if (await isMuted(ownerId, args.fromUserId)) return;
  const body = `${args.fromNickname}님이 '${feed?.title ?? "글"}'에 댓글을 남겼습니다.`;
  const url = commentPermalink(args.slug, args.commentId);
  await createNotification(ownerId, body, url);
  await sendToUser(ownerId, { title: "새 댓글", body, url });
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
  if (!args.content.includes("@")) return; // 멘션이 없으면 회원 목록을 읽지 않는다
  const members = await prisma.user.findMany({
    where: { role: "member", status: "approved" },
    select: { id: true, nickname: true, notifyOnMention: true },
  });
  const url = commentPermalink(args.slug, args.commentId);
  const body = `${args.fromNickname}님이 회원님을 멘션했습니다.`;
  // 멘션 대상(본인·off·미멘션·보낸 회원을 숨긴 회원 제외)을 모은 뒤 인앱·푸시를 각각 한 번에(대상 수 무관 상수 쿼리).
  let targets = pickMentioned(args.content, members)
    .filter((mb) => mb.id !== args.fromUserId && mb.notifyOnMention)
    .slice(0, MAX_MENTIONS)
    .map((mb) => mb.id);
  const muted = await mutedAmong(targets, args.fromUserId);
  targets = targets.filter((id) => !muted.has(id));
  if (targets.length === 0) return;
  await createNotifications(targets, body, url);
  await sendToUsers(targets, { title: "멘션", body, url });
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

// 새 가입 신청 → 관리자에게(승인 대기 목록으로). 인앱 + 웹 푸시.
export async function notifyAdminSignup(nickname: string) {
  const adminId = (await ensureAdminUser()).id;
  const body = `새 가입 신청: ${nickname}`;
  const url = "/admin/members/pending";
  await createNotification(adminId, body, url);
  await sendToUser(adminId, { title: "새 가입 신청", body, url });
}

export async function notifyAdminReport(args: {
  targetType: "comment" | "feed";
}) {
  const adminId = (await ensureAdminUser()).id;
  const what = args.targetType === "comment" ? "댓글" : "글";
  const body = `새 ${what} 신고가 접수되었습니다.`;
  const url = "/admin/reports";
  await createNotification(adminId, body, url);
  await sendToUser(adminId, { title: "새 신고", body, url });
}

// 알림 수신자 id: 회원은 본인, 관리자는 예약 관리자 User. 없으면 null.
export async function notificationRecipientId(): Promise<string | null> {
  const s = await getSession();
  if (s?.role === "member") return s.userId;
  if (s?.role === "admin") return findAdminUserId();
  return null;
}
