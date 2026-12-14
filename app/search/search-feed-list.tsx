"use client";
import LoadMoreFeedList from "@/app/feed/(list)/load-more-feed-list";
import type { FeedCard } from "@/app/feed/(list)/feed-card";
import { loadFeeds } from "@/app/feed/(list)/actions";

// 검색 결과 글 목록 + 더보기(블로그·커뮤니티 글 함께 — 범위 없는 loadFeeds). 검색어 강조.
export default function SearchFeedList({
  query,
  initialItems,
  initialHasMore,
  linkAuthors,
}: {
  query: string;
  initialItems: FeedCard[];
  initialHasMore: boolean;
  linkAuthors: boolean;
}) {
  return (
    <LoadMoreFeedList
      initialItems={initialItems}
      initialHasMore={initialHasMore}
      load={(skip) => loadFeeds(query, skip)}
      linkAuthors={linkAuthors}
      highlightQuery={query}
      empty={<p className="text-sm text-zinc-500">일치하는 글이 없습니다.</p>}
    />
  );
}
