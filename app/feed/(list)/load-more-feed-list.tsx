"use client";
import { useState, useTransition, type ReactNode } from "react";
import FeedCardItem from "./feed-card-item";
import { appendUnique, type FeedCard } from "./feed-card";

// 글 카드 목록 + "더보기"(무한스크롤 대신 버튼). 다음 페이지는 load(지금까지 받은 개수)로 —
// 서버 액션을 그대로 넘긴다. 저장한 글·팔로잉 공용.
export default function LoadMoreFeedList({
  initialItems,
  initialHasMore,
  load,
  empty,
  linkAuthors = true,
  highlightQuery,
}: {
  initialItems: FeedCard[];
  initialHasMore: boolean;
  load: (skip: number) => Promise<{ items: FeedCard[]; hasMore: boolean }>;
  empty: ReactNode;
  linkAuthors?: boolean;
  highlightQuery?: string; // 검색 결과면 제목·발췌의 검색어 강조
}) {
  const [items, setItems] = useState(initialItems);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loading, startLoad] = useTransition();

  function loadMore() {
    startLoad(async () => {
      const res = await load(items.length);
      // 로드 사이 목록이 바뀌면(새 글·저장 해제) 항목이 밀릴 수 있어 slug 기준 dedup(중복 키 방지).
      setItems((prev) => appendUnique(prev, res.items));
      setHasMore(res.hasMore);
    });
  }

  if (items.length === 0) return <>{empty}</>;

  return (
    <>
      <ul className="flex flex-col gap-6">
        {items.map((c) => (
          <FeedCardItem
            key={c.slug}
            card={c}
            linkAuthors={linkAuthors}
            highlightQuery={highlightQuery}
          />
        ))}
      </ul>
      {hasMore && (
        <div className="mt-6 text-center">
          <button
            type="button"
            onClick={loadMore}
            disabled={loading}
            className="rounded-full border border-black/15 px-5 py-2 text-sm hover:bg-black/[.03] disabled:opacity-50 dark:border-white/20 dark:hover:bg-white/[.05]"
          >
            {loading ? "불러오는 중…" : "더보기"}
          </button>
        </div>
      )}
    </>
  );
}
