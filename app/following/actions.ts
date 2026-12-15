"use server";
import { getMemberSession } from "@/lib/dal";
import { FOLLOWING_PAGE_SIZE, getFollowingFeed } from "@/lib/follows";
import { safeSkip } from "@/lib/feeds";
import { toFeedCard, type FeedCard } from "@/app/feed/(list)/feed-card";
import { guardPublicAccess } from "@/lib/site-config";

// 공개 액션은 모두 맨 앞에서 점검 모드 가드(점검 중 비관리자는 /maintenance로) — 페이지가 막혀도 액션은
// 직접 호출할 수 있어서. 누락은 app/maintenance-guard.test가 잡는다.

// 팔로잉 피드 다음 페이지(더보기). 비회원은 빈 결과. 공개 서버 액션 인자라 위치 값은 범위 안으로.
export async function loadFollowingFeeds(
  skip: number,
): Promise<{ items: FeedCard[]; hasMore: boolean }> {
  await guardPublicAccess();
  const session = await getMemberSession();
  if (!session) return { items: [], hasMore: false };
  const { items, hasMore } = await getFollowingFeed(
    session.userId,
    "member",
    safeSkip(skip),
    FOLLOWING_PAGE_SIZE,
  );
  return { items: items.map(toFeedCard), hasMore };
}
