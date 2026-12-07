"use server";
import { searchFeeds } from "@/lib/feeds";
import { guardPublicAccess } from "@/lib/site-config";
import { getMemberSession, getViewerRole } from "@/lib/dal";
import { getMutedIds } from "@/lib/mutes";
import { toFeedCard, type FeedCard } from "./feed-card";

type FeedPage = { items: FeedCard[]; hasMore: boolean };

export async function loadFeeds(
  q: string,
  skip: number,
  author?: "admin" | "member",
  tag?: string,
  sort?: "latest" | "popular",
): Promise<FeedPage> {
  await guardPublicAccess(); // 점검 중 비어드민은 무한스크롤/검색 데이터도 차단(→ /maintenance)
  const role = await getViewerRole();
  // 회원 글 목록(커뮤니티)은 뷰어가 숨긴 회원의 글을 뺀다(관리자 글 목록엔 회원 글이 없어 생략).
  const session = author === "member" ? await getMemberSession() : null;
  const { items, hasMore } = await searchFeeds({
    q,
    skip,
    role,
    author,
    tag,
    sort,
    excludeAuthorIds: session ? await getMutedIds(session.userId) : undefined,
  });
  return { items: items.map(toFeedCard), hasMore };
}
