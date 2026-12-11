"use client";
import LoadMoreFeedList from "@/app/feed/(list)/load-more-feed-list";
import type { FeedCard } from "@/app/feed/(list)/feed-card";
import { loadSavedFeeds } from "./actions";

// 저장한 글 목록 + "더보기". 카드·더보기는 공용 LoadMoreFeedList.
export default function SavedFeedList({
  initialItems,
  initialHasMore,
}: {
  initialItems: FeedCard[];
  initialHasMore: boolean;
}) {
  return (
    <LoadMoreFeedList
      initialItems={initialItems}
      initialHasMore={initialHasMore}
      load={loadSavedFeeds}
      empty={
        <p className="text-sm text-zinc-500">
          저장한 글이 없습니다. 글 상세에서 저장하면 여기에 모입니다.
        </p>
      }
    />
  );
}
