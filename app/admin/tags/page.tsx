import { verifySession } from "@/lib/dal";
import Link from "next/link";
import { INPUT_CLASS } from "@/lib/ui";
import { countUnusedTags, listTagsAdmin } from "@/lib/admin-tags";
import { prisma } from "@/lib/prisma";
import Pager, { parsePage } from "@/app/ui/pager";
import TagRow from "./tag-row";
import CleanupButton from "./cleanup-button";

export const metadata = { title: "태그 · 관리자" };

export default async function AdminTagsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; q?: string }>;
}) {
  await verifySession(); // 레이아웃 가드는 페이지 렌더를 막지 못한다 — 데이터 조회 전에 직접(admin-guard.test)
  const sp = await searchParams;
  const page = parsePage(sp.page);
  const q = (sp.q ?? "").trim();
  const [{ items, total, pageSize }, unused, allNames] = await Promise.all([
    listTagsAdmin(page, q),
    countUnusedTags(),
    // 합치기 입력 자동완성용 전체 태그 이름(개인 블로그 규모라 한 번에)
    prisma.tag.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
  ]);

  return (
    <section>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">태그</h1>
        <CleanupButton unused={unused} />
      </div>
      <form
        role="search"
        action="/admin/tags"
        className="mb-4 flex items-center gap-2 text-sm"
      >
        <label htmlFor="tag-q" className="sr-only">
          태그 검색
        </label>
        <input
          id="tag-q"
          name="q"
          type="search"
          defaultValue={q}
          placeholder="태그 이름"
          className={`${INPUT_CLASS} min-w-0 flex-1 py-1.5`}
        />
        <button
          type="submit"
          className="rounded border border-black/15 px-3 py-1.5 dark:border-white/20"
        >
          검색
        </button>
        {q && (
          <Link href="/admin/tags" className="text-zinc-500 hover:underline">
            초기화
          </Link>
        )}
      </form>
      <datalist id="tag-names">
        {allNames.map((t) => (
          <option key={t.name} value={t.name} />
        ))}
      </datalist>
      {items.length === 0 ? (
        <p className="text-sm text-zinc-500">
          {q ? `‘${q}’에 해당하는 태그가 없습니다.` : "태그가 없습니다."}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-black/[.06] dark:divide-white/[.1]">
          {items.map((t) => (
            <TagRow key={t.id} tag={t} />
          ))}
        </ul>
      )}
      <Pager
        page={page}
        total={total}
        pageSize={pageSize}
        basePath="/admin/tags"
        query={q ? `q=${encodeURIComponent(q)}` : ""}
      />
    </section>
  );
}
