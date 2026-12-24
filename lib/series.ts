import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import type { ViewerRole } from "@/lib/visibility";
import { FEED_LIST_SELECT } from "@/lib/feeds";
import { visibleFeedWhere } from "@/lib/feed-access";
import { createTtlCache } from "@/lib/ttl-cache";

// 시리즈 안 글 순서(관리자가 정한 seriesOrder, 같으면 먼저 쓴 글부터).
const SERIES_ORDER = [
  { seriesOrder: "asc" as const },
  { createdAt: "asc" as const },
];

export type SeriesSummary = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
};

// 관리자용: 전체 시리즈 + 글 수(가시성 무관).
export async function listSeries() {
  return prisma.series.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      slug: true,
      title: true,
      description: true,
      _count: { select: { feeds: true } },
    },
  });
}

export async function getSeriesById(id: string): Promise<SeriesSummary | null> {
  return prisma.series.findUnique({
    where: { id },
    select: { id: true, slug: true, title: true, description: true },
  });
}

async function getSeriesBySlugUncached(
  slug: string,
): Promise<SeriesSummary | null> {
  return prisma.series.findUnique({
    where: { slug },
    select: { id: true, slug: true, title: true, description: true },
  });
}

// 내비·홈의 "시리즈" 진입 링크 노출 여부: 뷰어가 볼 수 있는 시리즈 글이 하나라도 있는지(빈 페이지로 보내지 않게).
async function hasVisibleSeriesUncached(role: ViewerRole): Promise<boolean> {
  const one = await prisma.feed.findFirst({
    where: { ...visibleFeedWhere(role), seriesId: { not: null } },
    select: { id: true },
  });
  return one !== null;
}

// 공개 인덱스용: 뷰어가 볼 수 있는 글이 1개 이상인 시리즈만 글 수와 함께(글 수·제목순).
export async function getSeriesWithCounts(
  role: ViewerRole,
): Promise<{ slug: string; title: string; count: number }[]> {
  const grouped = await prisma.feed.groupBy({
    by: ["seriesId"],
    where: { ...visibleFeedWhere(role), seriesId: { not: null } },
    _count: { _all: true },
  });
  const ids = grouped
    .map((g) => g.seriesId)
    .filter((x): x is string => x !== null);
  if (ids.length === 0) return [];
  const series = await prisma.series.findMany({
    where: { id: { in: ids } },
    select: { id: true, slug: true, title: true },
  });
  const countById = new Map(grouped.map((g) => [g.seriesId, g._count._all]));
  return series
    .map((s) => ({
      slug: s.slug,
      title: s.title,
      count: countById.get(s.id) ?? 0,
    }))
    .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title, "ko"));
}

// 시리즈 페이지용: 가시 글을 순서대로(카드 렌더용 FEED_LIST_SELECT).
export async function getSeriesPosts(seriesId: string, role: ViewerRole) {
  return prisma.feed.findMany({
    where: { ...visibleFeedWhere(role), seriesId },
    orderBy: SERIES_ORDER,
    select: FEED_LIST_SELECT,
  });
}

// 관리자 편집용: 시리즈의 모든 글(가시성 무관) 순서대로.
export async function listSeriesPostsAdmin(seriesId: string) {
  return prisma.feed.findMany({
    where: { seriesId },
    orderBy: SERIES_ORDER,
    select: { id: true, slug: true, title: true, visibility: true },
  });
}

export type SeriesContext = {
  series: { slug: string; title: string };
  total: number;
  index: number; // 0-based
  prev: { slug: string; title: string } | null;
  next: { slug: string; title: string } | null;
};

// 글 상세용: 현재 글이 속한 시리즈에서의 위치 + 시리즈 내 이전/다음(가시 글 기준).
export async function getSeriesContext(
  feed: { id: string; seriesId: string | null },
  role: ViewerRole,
): Promise<SeriesContext | null> {
  if (!feed.seriesId) return null;
  const series = await prisma.series.findUnique({
    where: { id: feed.seriesId },
    select: { slug: true, title: true },
  });
  if (!series) return null;
  const posts = await prisma.feed.findMany({
    where: { ...visibleFeedWhere(role), seriesId: feed.seriesId },
    orderBy: SERIES_ORDER,
    select: { id: true, slug: true, title: true },
  });
  const index = posts.findIndex((p) => p.id === feed.id);
  if (index === -1) return null;
  const at = (i: number) =>
    i >= 0 && i < posts.length
      ? { slug: posts[i].slug, title: posts[i].title }
      : null;
  return {
    series,
    total: posts.length,
    index,
    prev: at(index - 1),
    next: at(index + 1),
  };
}

// ── CRUD / 멤버십(관리자) ──

export async function createSeries(input: {
  slug: string;
  title: string;
  description?: string;
}) {
  return prisma.series.create({
    data: {
      slug: input.slug,
      title: input.title,
      description: input.description?.trim() || null,
    },
  });
}

export async function updateSeries(
  id: string,
  input: { slug: string; title: string; description?: string },
) {
  await prisma.series.update({
    where: { id },
    data: {
      slug: input.slug,
      title: input.title,
      description: input.description?.trim() || null,
    },
  });
}

// 시리즈 삭제: 포함 글은 미배정으로 보존(FK SetNull과 별개로 명시 처리해 결정적).
export async function deleteSeries(id: string) {
  await prisma.$transaction([
    prisma.feed.updateMany({
      where: { seriesId: id },
      data: { seriesId: null },
    }),
    prisma.series.delete({ where: { id } }),
  ]);
}

// 글의 시리즈 배정 변경. 새 시리즈면 맨 뒤(order=max+1), null이면 해제. 변화 없으면 no-op.
export async function assignFeedSeries(
  feedId: string,
  seriesId: string | null,
  db: Pick<typeof prisma, "feed"> = prisma, // 글 저장 트랜잭션 안에서 호출 가능
) {
  const cur = await db.feed.findUnique({
    where: { id: feedId },
    select: { seriesId: true },
  });
  const current = cur?.seriesId ?? null;
  if (current === (seriesId || null)) return;
  if (!seriesId) {
    await db.feed.update({
      where: { id: feedId },
      data: { seriesId: null },
    });
    return;
  }
  const agg = await db.feed.aggregate({
    where: { seriesId, id: { not: feedId } },
    _max: { seriesOrder: true },
  });
  const order = (agg._max.seriesOrder ?? -1) + 1;
  await db.feed.update({
    where: { id: feedId },
    data: { seriesId, seriesOrder: order },
  });
}

export async function removeFromSeries(feedId: string) {
  await prisma.feed.update({ where: { id: feedId }, data: { seriesId: null } });
}

// 주어진 순서(id 배열)대로 seriesOrder를 0,1,2…로 갱신. 해당 시리즈 소속 글만
// 갱신(updateMany where {id, seriesId})해 타 시리즈 오염을 방지.
export async function reorderSeries(
  seriesId: string,
  orderedFeedIds: string[],
) {
  await prisma.$transaction(
    orderedFeedIds.map((id, i) =>
      prisma.feed.updateMany({
        where: { id, seriesId },
        data: { seriesOrder: i },
      }),
    ),
  );
}

// 시리즈 slug 조회 — 같은 요청 안(generateMetadata + 페이지 등)의 중복 조회를 1회로(React cache).
export const getSeriesBySlug = cache(getSeriesBySlugUncached);

// 가시 시리즈 존재 여부(레이아웃 내비 + 홈) — 같은 요청 안(generateMetadata + 페이지 등)의 중복 조회를 1회로(React cache).
export const hasVisibleSeries = cache(hasVisibleSeriesUncached);

// 레이아웃(모든 페이지)·홈용: 요청 사이에도 캐시(역할별 1분) — 보이는 시리즈 글이 드물면 공개 글 전체를 훑었다.
// 글·시리즈 변경 때 clearPublicCaches()가 비운다(lib/public-cache).
export const visibleSeriesCache = createTtlCache<boolean>({
  name: "visible-series",
  ttlMs: 60_000,
  max: 4,
});
export function getCachedHasVisibleSeries(role: ViewerRole) {
  return visibleSeriesCache.getOrSet(role, () =>
    hasVisibleSeriesUncached(role),
  );
}
