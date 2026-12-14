import Link from "next/link";
import { guardPublicAccess } from "@/lib/site-config";
import { getMemberSession, getViewerRole } from "@/lib/dal";
import { getMutedIds } from "@/lib/mutes";
import { searchSite } from "@/lib/search";
import { MAX_SEARCH_QUERY } from "@/lib/feeds";
import { toFeedCard } from "@/app/feed/(list)/feed-card";
import Avatar from "@/app/avatar";
import SearchFeedList from "./search-feed-list";

// 사이트 전체 검색. 결과는 검색어마다 달라지는 얇은 페이지라 색인 제외.
export const metadata = { title: "검색", robots: { index: false } };
export const dynamic = "force-dynamic";

const H2 = "mb-3 text-lg font-semibold tracking-tight";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  // 레이아웃 가드는 페이지 렌더를 막지 못한다(병렬 렌더) → 페이지에서도 가드.
  await guardPublicAccess();
  const sp = await searchParams;
  const q = (Array.isArray(sp.q) ? sp.q[0] : sp.q) ?? "";
  const [role, session] = await Promise.all([
    getViewerRole(),
    getMemberSession(),
  ]);
  const mutedIds = session ? await getMutedIds(session.userId) : undefined;
  const result = await searchSite(q, { role, mutedIds });
  const empty =
    result &&
    result.posts.items.length === 0 &&
    result.series.length === 0 &&
    result.tags.length === 0 &&
    !result.members?.length;

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">
        {result ? `‘${result.query}’ 검색 결과` : "검색"}
      </h1>
      <form role="search" action="/search" className="mb-8 flex gap-2">
        <label htmlFor="site-search" className="sr-only">
          검색어
        </label>
        <input
          id="site-search"
          type="search"
          name="q"
          defaultValue={result?.query ?? q}
          maxLength={MAX_SEARCH_QUERY}
          placeholder="글·시리즈·태그·회원 검색"
          className="min-w-0 flex-1 rounded-full border border-black/15 bg-transparent px-4 py-2 text-sm dark:border-white/20"
        />
        <button
          type="submit"
          className="bg-foreground text-background rounded-full px-5 py-2 text-sm font-medium"
        >
          검색
        </button>
      </form>

      {result && empty && (
        <p className="text-zinc-500">
          ‘{result.query}’에 대한 결과가 없습니다.
        </p>
      )}

      {result && !empty && (
        <div className="flex flex-col gap-10">
          {(result.series.length > 0 || result.tags.length > 0) && (
            <div className="flex flex-col gap-6">
              {result.series.length > 0 && (
                <section aria-labelledby="search-series">
                  <h2 id="search-series" className={H2}>
                    시리즈 {result.series.length}
                  </h2>
                  <ul className="flex flex-wrap gap-2">
                    {result.series.map((s) => (
                      <li key={s.slug}>
                        <Link
                          href={`/series/${s.slug}`}
                          className="inline-block rounded-full border border-black/15 px-3 py-1 text-sm hover:bg-black/[.03] dark:border-white/20 dark:hover:bg-white/[.05]"
                        >
                          {s.title}{" "}
                          <span className="text-zinc-500">{s.count}편</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {result.tags.length > 0 && (
                <section aria-labelledby="search-tags">
                  <h2 id="search-tags" className={H2}>
                    태그 {result.tags.length}
                  </h2>
                  <ul className="flex flex-wrap gap-2">
                    {result.tags.map((t) => (
                      <li key={t.slug}>
                        <Link
                          href={`/feed/tags/${encodeURIComponent(t.slug)}`}
                          className="inline-block rounded-full border border-black/15 px-3 py-1 text-sm hover:bg-black/[.03] dark:border-white/20 dark:hover:bg-white/[.05]"
                        >
                          #{t.name}{" "}
                          <span className="text-zinc-500">{t.count}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}

          {result.members && result.members.length > 0 && (
            <section aria-labelledby="search-members">
              <h2 id="search-members" className={H2}>
                회원 {result.members.length}
              </h2>
              <ul className="flex flex-col divide-y divide-black/[.06] dark:divide-white/[.1]">
                {result.members.map((u) => (
                  <li key={u.id} className="flex items-center gap-3 py-2">
                    <Avatar src={u.avatarUrl} nickname={u.nickname} size={32} />
                    <div className="min-w-0">
                      <Link
                        href={`/u/${u.id}`}
                        className="font-medium hover:underline"
                      >
                        {u.nickname}
                      </Link>
                      {u.bio && (
                        <p className="truncate text-sm text-zinc-500">
                          {u.bio}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="search-posts">
            <h2 id="search-posts" className={H2}>
              글
            </h2>
            <SearchFeedList
              query={result.query}
              initialItems={result.posts.items.map(toFeedCard)}
              initialHasMore={result.posts.hasMore}
              linkAuthors={role !== "anon"}
            />
          </section>
        </div>
      )}
    </main>
  );
}
