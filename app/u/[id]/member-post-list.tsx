"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { loadMemberPosts, type MemberPostRow } from "./actions";

// 프로필 작성 글 + 더보기. 불러온 결과는 화면 읽기 프로그램에 알린다.
export default function MemberPostList({
  authorId,
  initialItems,
  initialHasMore,
}: {
  authorId: string;
  initialItems: MemberPostRow[];
  initialHasMore: boolean;
}) {
  const [items, setItems] = useState(initialItems);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [status, setStatus] = useState("");
  const [loading, startLoad] = useTransition();

  function loadMore() {
    startLoad(async () => {
      const res = await loadMemberPosts(authorId, items.length);
      // 불러오는 사이 새 글이 생기면 항목이 밀릴 수 있어 id로 중복 제외.
      const seen = new Set(items.map((p) => p.id));
      const added = res.items.filter((p) => !seen.has(p.id));
      setItems([...items, ...added]);
      setHasMore(res.hasMore);
      setStatus(`${added.length}개 더 불러왔습니다.`);
    });
  }

  return (
    <>
      <ul className="flex flex-col divide-y divide-black/[.06] dark:divide-white/[.1]">
        {items.map((p) => (
          <li
            key={p.id}
            className="flex items-center justify-between gap-3 py-2 text-sm"
          >
            <Link
              href={`/feed/${p.slug}`}
              className="min-w-0 flex-1 truncate hover:underline"
            >
              {p.title}
            </Link>
            <span className="shrink-0 text-zinc-500">
              조회 {p.viewCount.toLocaleString()}
            </span>
          </li>
        ))}
      </ul>
      {hasMore && (
        <div className="text-center">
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
      <p role="status" className="sr-only">
        {status}
      </p>
    </>
  );
}
