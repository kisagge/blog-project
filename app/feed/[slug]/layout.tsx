import { headers } from "next/headers";
import { permanentRedirect } from "next/navigation";
import { getFeedBySlug } from "@/lib/feeds";
import { resolveSlugAlias } from "@/lib/feed-slugs";

// 옛 글 주소(slug)로 들어오면 새 주소로 영구 이동(308). 페이지가 아니라 레이아웃에서 하는 이유: 글 상세엔
// 로딩 화면(loading.tsx)이 있어 페이지에서 이동하면 응답이 200으로 확정된 뒤라 진짜 308이 아니라 화면 안 이동이
// 된다(검색엔진이 영구 이동으로 보지 않음) — 레이아웃은 로딩 경계 밖이라 진짜 308.
// 레이아웃은 쿼리를 받지 못해 프록시가 넘긴 원래 쿼리(x-search)에서 아는 값(댓글 링크 c·정렬 sort)만 붙인다.
export default async function FeedSlugLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  // 지금 주소인 글은 그대로(페이지와 같은 조회 — 요청 단위로 캐시돼 추가 비용 없음)
  if (!(await getFeedBySlug(slug))) {
    const moved = await resolveSlugAlias(slug);
    if (moved)
      permanentRedirect(
        `/feed/${moved}${keptQuery((await headers()).get("x-search"))}`,
      );
  }
  return children;
}

// 원래 쿼리에서 글 상세가 쓰는 값만(그 밖의 값·잘못된 값은 버림).
function keptQuery(search: string | null): string {
  const src = new URLSearchParams(search ?? "");
  const out = new URLSearchParams();
  const c = src.get("c");
  if (c && /^[\w-]{1,64}$/.test(c)) out.set("c", c);
  const sort = src.get("sort");
  if (sort === "popular" || sort === "newest") out.set("sort", sort);
  const q = out.toString();
  return q ? `?${q}` : "";
}
