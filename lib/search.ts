import "server-only";
import { prisma } from "@/lib/prisma";
import { MAX_SEARCH_QUERY, searchFeeds } from "@/lib/feeds";
import { visibleFeedWhere } from "@/lib/feed-access";
import { getTagsWithCounts } from "@/lib/tags";
import { createTtlCache } from "@/lib/ttl-cache";
import { nicknameKey } from "@/lib/nickname";
import type { ViewerRole } from "@/lib/visibility";

// 사이트 전체 검색(/search). 예전엔 검색이 피드·커뮤니티 목록 안에만 있고 둘이 따로라, 블로그 글과 회원 글을
// 한 번에 찾거나 시리즈·태그·회원을 찾을 곳이 없었다. 한 검색어로:
// - 글: 블로그 글 + 커뮤니티 글(기존 검색과 같은 FTS 관련도·뷰어 가시 범위, 숨긴 회원의 글 제외)
// - 시리즈·태그: 뷰어가 볼 수 있는 글이 있는 것만, 이름에 검색어가 들어간 것
// - 회원: 회원 뷰어에게만(프로필이 회원 전용), 승인 회원, 닉네임 정규화 키로(대소문자·공백·전각 무시)
// 빈 검색어면 null(검색하지 않음).

const MEMBER_LIMIT = 10;
const NAMED_LIMIT = 20; // 시리즈·태그

export type SiteSearchResult = {
  query: string;
  posts: Awaited<ReturnType<typeof searchFeeds>>;
  series: { slug: string; title: string; count: number }[];
  tags: { name: string; slug: string; count: number }[];
  members:
    | {
        id: string;
        nickname: string;
        avatarUrl: string | null;
        bio: string | null;
      }[]
    | null; // 비회원에겐 null(영역 자체 없음)
};

const NAME_CANDIDATES = 100; // 이름이 맞는 태그·시리즈 후보 상한(그중 볼 수 있는 글이 있는 것만 남는다)

type Counted<T> = T & { count: number };
const byCountThenName =
  <T extends { count: number }>(name: (t: T) => string) =>
  (a: T, b: T) =>
    b.count - a.count || name(a).localeCompare(name(b), "ko");

// 이름에 검색어가 들어간 태그 중 뷰어가 볼 수 있는 글이 있는 것(글 수순). 태그 글 수는 전체를 집계해 이름으로
// 거르되, 집계는 역할별 1분 캐시 — 검색할 때마다 다시 세지 않게(글 수가 잠깐 늦을 뿐).
// (이름이 맞는 태그 id로 먼저 좁히면 오히려 느렸다: tagId IN이 붙으면 SQLite가 글을 먼저 읽고 글마다 태그 수만큼
// 조회해, 글 2만·태그 후보 100개에서 18ms → 345ms. 실측으로 확인해 전체 집계 + 캐시로.)
const tagCounts = createTtlCache<Awaited<ReturnType<typeof getTagsWithCounts>>>(
  { name: "search-tag-counts", ttlMs: 60_000, max: 4 },
);
async function matchingTags(query: string, role: ViewerRole) {
  const all = await tagCounts.getOrSet(role, () => getTagsWithCounts(role));
  const q = query.toLocaleLowerCase("ko");
  return all
    .filter((t) => t.name.toLocaleLowerCase("ko").includes(q))
    .slice(0, NAMED_LIMIT);
}

// 제목에 검색어가 들어간 시리즈 중 뷰어가 볼 수 있는 글이 있는 것(태그와 같은 방식).
async function matchingSeries(query: string, role: ViewerRole) {
  const series = await prisma.series.findMany({
    where: { title: { contains: query } },
    select: { id: true, slug: true, title: true },
    take: NAME_CANDIDATES,
  });
  if (!series.length) return [];
  const grouped = await prisma.feed.groupBy({
    by: ["seriesId"],
    where: {
      ...visibleFeedWhere(role),
      seriesId: { in: series.map((s) => s.id) },
    },
    _count: { _all: true },
  });
  const count = new Map(grouped.map((g) => [g.seriesId, g._count._all]));
  return series
    .map((s): Counted<{ slug: string; title: string }> => ({
      slug: s.slug,
      title: s.title,
      count: count.get(s.id) ?? 0,
    }))
    .filter((s) => s.count > 0)
    .sort(byCountThenName((s) => s.title))
    .slice(0, NAMED_LIMIT);
}

export async function searchSite(
  raw: string,
  { role, mutedIds }: { role: ViewerRole; mutedIds?: string[] },
): Promise<SiteSearchResult | null> {
  const query = raw.trim().slice(0, MAX_SEARCH_QUERY);
  if (!query) return null;
  const key = nicknameKey(query);
  const [posts, series, tags, members] = await Promise.all([
    searchFeeds({ q: query, role, excludeAuthorIds: mutedIds }),
    matchingSeries(query, role),
    matchingTags(query, role),
    role === "anon" || !key
      ? Promise.resolve(role === "anon" ? null : [])
      : prisma.user.findMany({
          where: {
            role: "member",
            status: "approved",
            nicknameKey: { contains: key },
          },
          orderBy: { nickname: "asc" },
          take: MEMBER_LIMIT,
          select: { id: true, nickname: true, avatarUrl: true, bio: true },
        }),
  ]);
  return {
    query,
    posts,
    series,
    tags,
    members,
  };
}
