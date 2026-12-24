"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import type { UserCommentItem } from "@/lib/comments";
import { commentPermalink } from "@/lib/share";
import KstTime from "@/app/ui/kst-time";
import { loadMemberComments } from "./actions";

// 프로필 댓글 + 더보기(작성 글 목록과 같은 방식). 예전엔 최근 20개에서 끝나 예전 댓글을 찾을 길이 없었다.
export default function MemberCommentList({
  authorId,
  initialItems,
  initialHasMore,
}: {
  authorId: string;
  initialItems: UserCommentItem[];
  initialHasMore: boolean;
}) {
  const [items, setItems] = useState(initialItems);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [status, setStatus] = useState("");
  const [loading, startLoad] = useTransition();

  function loadMore() {
    startLoad(async () => {
      const res = await loadMemberComments(authorId, items.length);
      // 불러오는 사이 새 댓글이 생기면 항목이 밀릴 수 있어 id로 중복 제외.
      const seen = new Set(items.map((c) => c.id));
      const added = res.items.filter((c) => !seen.has(c.id));
      setItems([...items, ...added]);
      setHasMore(res.hasMore);
      setStatus(`${added.length}개 더 불러왔습니다.`);
    });
  }

  return (
    <>
      <ul className="flex flex-col divide-y divide-black/[.06] dark:divide-white/[.1]">
        {items.map((c) => (
          <li key={c.id} className="py-2 text-sm">
            <Link
              href={commentPermalink(c.feed.slug, c.id)}
              className="group block"
            >
              <span className="line-clamp-2 text-zinc-700 group-hover:underline dark:text-zinc-300">
                {c.content}
              </span>
              <span className="mt-0.5 block text-xs text-zinc-500">
                ‘{c.feed.title}’ · <KstTime value={c.createdAt} />
              </span>
            </Link>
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
            {loading ? "불러오는 중…" : "댓글 더 보기"}
          </button>
        </div>
      )}
      <p role="status" className="sr-only">
        {status}
      </p>
    </>
  );
}
