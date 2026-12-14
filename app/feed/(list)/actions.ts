"use server";
import { z } from "zod";
import { MAX_SEARCH_QUERY, safeSkip, searchFeeds } from "@/lib/feeds";
import { guardPublicAccess } from "@/lib/site-config";
import { getMemberSession, getViewerRole } from "@/lib/dal";
import { getMutedIds } from "@/lib/mutes";
import { toFeedCard, type FeedCard } from "./feed-card";

type FeedPage = { items: FeedCard[]; hasMore: boolean };
const EMPTY: FeedPage = { items: [], hasMore: false };

// 누구나 부를 수 있는 공개 서버 액션이라 인자 형식을 검사한다(타입은 컴파일 때만 보장).
// 검색어는 길이만 줄이고(검색창 입력이 길어도 동작), 범위·정렬 값이 목록에 없으면 빈 결과.
const LoadArgs = z.object({
  q: z.string().transform((s) => s.slice(0, MAX_SEARCH_QUERY)),
  author: z.enum(["admin", "member"]).optional(),
  tag: z.string().max(64).optional(),
  sort: z.enum(["latest", "popular"]).optional(),
});

export async function loadFeeds(
  q: string,
  skip: number,
  author?: "admin" | "member",
  tag?: string,
  sort?: "latest" | "popular",
): Promise<FeedPage> {
  await guardPublicAccess(); // 점검 중 비어드민은 무한스크롤/검색 데이터도 차단(→ /maintenance)
  const args = LoadArgs.safeParse({ q, author, tag, sort });
  if (!args.success) return EMPTY;
  const role = await getViewerRole();
  // 회원 뷰어는 숨긴 회원의 글을 뺀다 — 커뮤니티뿐 아니라 범위 없는 사이트 검색(블로그+커뮤니티 글)도.
  // 관리자 글 목록엔 회원 글이 없어 조회를 생략.
  const session =
    args.data.author === "admin" ? null : await getMemberSession();
  const { items, hasMore } = await searchFeeds({
    ...args.data,
    skip: safeSkip(skip),
    role,
    excludeAuthorIds: session ? await getMutedIds(session.userId) : undefined,
  });
  return { items: items.map(toFeedCard), hasMore };
}
