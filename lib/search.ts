import "server-only";
import { prisma } from "@/lib/prisma";
import { MAX_SEARCH_QUERY, searchFeeds } from "@/lib/feeds";
import { getSeriesWithCounts } from "@/lib/series";
import { getTagsWithCounts } from "@/lib/tags";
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

const includesFolded = (text: string, q: string) =>
  text.toLocaleLowerCase("ko").includes(q.toLocaleLowerCase("ko"));

export async function searchSite(
  raw: string,
  { role, mutedIds }: { role: ViewerRole; mutedIds?: string[] },
): Promise<SiteSearchResult | null> {
  const query = raw.trim().slice(0, MAX_SEARCH_QUERY);
  if (!query) return null;
  const key = nicknameKey(query);
  const [posts, series, tags, members] = await Promise.all([
    searchFeeds({ q: query, role, excludeAuthorIds: mutedIds }),
    getSeriesWithCounts(role),
    getTagsWithCounts(role),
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
    series: series
      .filter((s) => includesFolded(s.title, query))
      .slice(0, NAMED_LIMIT),
    tags: tags
      .filter((t) => includesFolded(t.name, query))
      .slice(0, NAMED_LIMIT),
    members,
  };
}
