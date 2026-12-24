import "server-only";
import { prisma } from "@/lib/prisma";
import type { ViewerRole } from "@/lib/visibility";
import { FEED_LIST_SELECT, FEED_LATEST_ORDER } from "@/lib/feeds";
import { notifyFollow } from "@/lib/notifications";
import { swallow } from "@/lib/log";
import { visibleFeedWhere } from "@/lib/feed-access";
import { pageWindow, sliceHasMore } from "@/lib/pagination";
import type { Result } from "@/lib/result";
import { blockBetween } from "@/lib/blocks";

export type FollowResult = Result;

// 회원이 다른 회원을 팔로우. 자기 자신·미존재·비승인·관리자 대상은 거부.
// 중복은 무시(idempotent) — 이미 있으면 조기 반환, 동시 생성 충돌(unique)도 삼킨다.
// 알림은 실제로 새 행을 만든 경우에만(fire-and-forget).
export async function followUser(
  followerId: string,
  followingId: string,
): Promise<FollowResult> {
  if (followerId === followingId)
    return { ok: false, error: "자기 자신은 팔로우할 수 없습니다." };
  const target = await prisma.user.findUnique({
    where: { id: followingId },
    select: { role: true, status: true, nickname: true },
  });
  if (!target || target.role !== "member" || target.status !== "approved")
    return { ok: false, error: "팔로우할 수 없는 대상입니다." };
  // 차단 사이(어느 방향이든)엔 팔로우 불가 — 차단당한 쪽엔 일반 문구.
  const block = await blockBetween(followerId, followingId);
  if (block === "by-me")
    return {
      ok: false,
      error:
        "차단한 회원은 팔로우할 수 없습니다. 차단을 해제하면 다시 할 수 있습니다.",
    };
  if (block === "by-them")
    return { ok: false, error: "팔로우할 수 없는 대상입니다." };

  const existing = await prisma.follow.findUnique({
    where: { followerId_followingId: { followerId, followingId } },
    select: { id: true },
  });
  if (existing) return { ok: true }; // 이미 팔로우 중

  const follower = await prisma.user.findUnique({
    where: { id: followerId },
    select: { nickname: true },
  });
  try {
    // 확인과 쓰기 사이에 차단이 끼어들면(차단은 서로의 팔로우를 지운다) 차단 뒤 팔로우가 남는다 →
    // 쓰기 직전에 같은 트랜잭션에서 다시 확인.
    const created = await prisma.$transaction(async (tx) => {
      if (await blockBetween(followerId, followingId, tx)) return false;
      await tx.follow.create({ data: { followerId, followingId } });
      return true;
    });
    if (!created) return { ok: false, error: "팔로우할 수 없는 대상입니다." };
  } catch {
    // 동시 요청으로 그 사이 이미 생성됨(unique 충돌) → 이미 팔로우로 간주(알림 없음).
    return { ok: true };
  }
  if (follower) {
    void notifyFollow({
      followingId,
      fromUserId: followerId,
      fromNickname: follower.nickname,
    }).catch(swallow("notify:follow")); // 알림 실패가 팔로우를 막지 않게.
  }
  return { ok: true };
}

export async function unfollowUser(followerId: string, followingId: string) {
  await prisma.follow.deleteMany({ where: { followerId, followingId } });
}

export async function isFollowing(
  followerId: string,
  followingId: string,
): Promise<boolean> {
  const f = await prisma.follow.findUnique({
    where: { followerId_followingId: { followerId, followingId } },
    select: { id: true },
  });
  return f !== null;
}

export async function getFollowCounts(
  userId: string,
): Promise<{ followers: number; following: number }> {
  const [followers, following] = await Promise.all([
    prisma.follow.count({ where: { followingId: userId } }),
    prisma.follow.count({ where: { followerId: userId } }),
  ]);
  return { followers, following };
}

// 내가 팔로우하는 회원 id 목록.
export async function getFollowingIds(followerId: string): Promise<string[]> {
  const rows = await prisma.follow.findMany({
    where: { followerId },
    select: { followingId: true },
  });
  return rows.map((r) => r.followingId);
}

// 팔로잉 화면 한 번에 보여 줄 글 수(더보기 단위).
export const FOLLOWING_PAGE_SIZE = 20;

// 활동 피드: 팔로우한 회원들의 게시·미숨김 글을 뷰어 가시 범위로 최신순.
export async function getFollowingFeed(
  followerId: string,
  role: ViewerRole,
  skip = 0,
  take = 10,
) {
  const ids = await getFollowingIds(followerId);
  if (ids.length === 0) return { items: [], hasMore: false };
  const rows = await prisma.feed.findMany({
    where: {
      authorId: { in: ids },
      ...visibleFeedWhere(role),
    },
    orderBy: FEED_LATEST_ORDER,
    skip,
    take: take + 1,
    select: FEED_LIST_SELECT,
  });
  return sliceHasMore(rows, take);
}

// ── 팔로워·팔로잉 목록(프로필에서) ──
// 프로필의 팔로워·팔로잉 수가 눌리지 않는 글자뿐이라 누가 팔로우하는지 볼 수 없었다. 승인 회원만(차단·탈퇴 제외),
// 최근 팔로우 순, 페이지 나눔.
export const FOLLOW_PAGE_SIZE = 30;
const MEMBER_CARD = {
  id: true,
  nickname: true,
  avatarUrl: true,
  bio: true,
} as const;
const ACTIVE_MEMBER = { role: "member", status: "approved" } as const;

export async function listFollowers(
  userId: string,
  page: number,
  pageSize = FOLLOW_PAGE_SIZE,
) {
  const where = { followingId: userId, follower: ACTIVE_MEMBER };
  const { skip, take } = pageWindow(page, pageSize);
  const [rows, total] = await Promise.all([
    prisma.follow.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take,
      select: { follower: { select: MEMBER_CARD } },
    }),
    prisma.follow.count({ where }),
  ]);
  return { items: rows.map((r) => r.follower), total, pageSize };
}

export async function listFollowing(
  userId: string,
  page: number,
  pageSize = FOLLOW_PAGE_SIZE,
) {
  const where = { followerId: userId, following: ACTIVE_MEMBER };
  const { skip, take } = pageWindow(page, pageSize);
  const [rows, total] = await Promise.all([
    prisma.follow.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take,
      select: { following: { select: MEMBER_CARD } },
    }),
    prisma.follow.count({ where }),
  ]);
  return { items: rows.map((r) => r.following), total, pageSize };
}
