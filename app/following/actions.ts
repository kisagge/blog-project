"use server";
import { getMemberSession } from "@/lib/dal";
import { FOLLOWING_PAGE_SIZE, getFollowingFeed } from "@/lib/follows";
import { safeSkip } from "@/lib/feeds";
import { toFeedCard, type FeedCard } from "@/app/feed/(list)/feed-card";

// 팔로잉 피드 다음 페이지(더보기). 비회원은 빈 결과. 공개 서버 액션 인자라 위치 값은 범위 안으로.
export async function loadFollowingFeeds(
  skip: number,
): Promise<{ items: FeedCard[]; hasMore: boolean }> {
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
