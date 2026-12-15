"use server";
import { getSession } from "@/lib/dal";
import { listSavedFeeds } from "@/lib/bookmarks";
import { safeSkip } from "@/lib/feeds";
import { toFeedCard, type FeedCard } from "@/app/feed/(list)/feed-card";
import { guardPublicAccess } from "@/lib/site-config";

// 공개 액션은 모두 맨 앞에서 점검 모드 가드(점검 중 비관리자는 /maintenance로) — 페이지가 막혀도 액션은
// 직접 호출할 수 있어서. 누락은 app/maintenance-guard.test가 잡는다.

export type SavedPage = { items: FeedCard[]; hasMore: boolean };

// 저장 목록 다음 페이지(더보기). 비회원은 빈 결과.
export async function loadSavedFeeds(skip: number): Promise<SavedPage> {
  await guardPublicAccess();
  const session = await getSession();
  if (session?.role !== "member") return { items: [], hasMore: false };
  // 공개 서버 액션 인자 — 음수·소수 skip이 Prisma 오류(500)가 되지 않게
  const { items, hasMore } = await listSavedFeeds(session.userId, {
    skip: safeSkip(skip),
  });
  return { items: items.map(toFeedCard), hasMore };
}
