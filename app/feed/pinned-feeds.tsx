import Link from "next/link";

// 관리자가 고정한 글(홈·피드 첫 화면 위). 아래 목록과 겹쳐 같은 카드가 두 번 나오지 않게 제목·요약만 간단히.
export default function PinnedFeeds({
  items,
}: {
  items: { slug: string; title: string; summary: string | null }[];
}) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="pinned-title" className="flex flex-col gap-2">
      <h2 id="pinned-title" className="text-lg font-semibold tracking-tight">
        고정된 글
      </h2>
      <ul className="flex flex-col gap-2">
        {items.map((f) => (
          <li key={f.slug}>
            <Link
              href={`/feed/${f.slug}`}
              className="group block rounded-lg border border-black/[.08] px-4 py-3 hover:bg-black/[.02] dark:border-white/[.145] dark:hover:bg-white/[.03]"
            >
              <span className="font-medium tracking-tight group-hover:underline">
                {f.title}
              </span>
              {f.summary && (
                <span className="mt-0.5 line-clamp-1 block text-sm text-zinc-600 dark:text-zinc-400">
                  {f.summary}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
