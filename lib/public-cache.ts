import "server-only";
import type { MetadataRoute } from "next";
import { createTtlCache } from "@/lib/ttl-cache";
import { rssCache } from "@/lib/rss";
import { tagCountsCache } from "@/lib/tags";
import { visibleSeriesCache } from "@/lib/series";
import { popularFeedsCache } from "@/lib/feeds";

// 공개 콘텐츠에서 만든 결과 캐시들 — RSS(lib/rss)·sitemap·태그 글 수(lib/tags). 요청마다 다시 계산하지 않고,
// 글이 바뀌는 곳(관리자 글 저장·삭제·공개 범위, 시리즈·태그 변경, 예약 발행)에서 clearPublicCaches()로 한 번에 비운다.

// sitemap(10분). 크롤러가 긁을 때마다 글·캐릭터·시리즈·태그를 전부 다시 조회하던 것.
export const sitemapCache = createTtlCache<MetadataRoute.Sitemap>({
  name: "sitemap",
  ttlMs: 10 * 60_000,
  max: 1,
});

export function clearPublicCaches() {
  rssCache.clear();
  sitemapCache.clear();
  tagCountsCache.clear();
  visibleSeriesCache.clear();
  popularFeedsCache.clear();
}
