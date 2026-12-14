"use client";
import LoadMoreFeedList from "@/app/feed/(list)/load-more-feed-list";
import type { FeedCard } from "@/app/feed/(list)/feed-card";
import { loadFeeds } from "@/app/feed/(list)/actions";

// 태그 글 목록 + 더보기(loadFeeds의 태그 필터 — 첫 쪽과 같은 searchFeeds 기준).
export default function TagFeedList({
  tag,
  initialItems,
  initialHasMore,
  linkAuthors,
}: {
  tag: string;
  initialItems: FeedCard[];
  initialHasMore: boolean;
  linkAuthors: boolean;
}) {
  return (
    <LoadMoreFeedList
      initialItems={initialItems}
      initialHasMore={initialHasMore}
      load={(skip) => loadFeeds("", skip, undefined, tag)}
      linkAuthors={linkAuthors}
      empty={
        <p className="text-zinc-500">아직 이 태그의 공개 글이 없습니다.</p>
      }
    />
  );
}
