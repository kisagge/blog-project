// 공개 콘텐츠 캐시(RSS·sitemap·태그 글 수): 요청마다 다시 계산하지 않고, 글이 바뀌는 곳에서 한 번에 비운다.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeFeed } from "@/lib/test-factories";

type Db = Awaited<ReturnType<typeof setupTestDb>>["prisma"];
let prisma: Db;
let cleanup: () => Promise<void>;

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma;
  cleanup = db.cleanup;
});
afterAll(async () => {
  await cleanup();
});

const publicFeed = (slug: string) =>
  makeFeed(prisma, {
    slug,
    status: "published",
    visibility: "public",
    publishedAt: new Date(),
  });

describe("공개 콘텐츠 캐시", () => {
  test("sitemap은 캐시에서 — 글이 바뀌는 곳에서 clearPublicCaches()로 바로 반영", async () => {
    const sitemap = (await import("@/app/sitemap")).default;
    const { clearPublicCaches } = await import("@/lib/public-cache");
    await publicFeed("pc-a");
    clearPublicCaches();
    const urls = async () => (await sitemap()).map((e) => e.url);
    expect((await urls()).some((u) => u.endsWith("/feed/pc-a"))).toBe(true);
    await publicFeed("pc-b"); // 캐시를 비우지 않고 추가 → 아직 안 보임(다시 계산하지 않음)
    expect((await urls()).some((u) => u.endsWith("/feed/pc-b"))).toBe(false);
    clearPublicCaches();
    expect((await urls()).some((u) => u.endsWith("/feed/pc-b"))).toBe(true);
  });

  test("태그 글 수(태그 화면·검색 공용)도 역할별 캐시 — 비우면 바로 반영", async () => {
    const { getCachedTagsWithCounts } = await import("@/lib/tags");
    const { clearPublicCaches } = await import("@/lib/public-cache");
    const f = await publicFeed("pc-tag");
    const tag = await prisma.tag.create({
      data: { name: "캐시태그", slug: "cache-tag" },
    });
    await prisma.feedTag.create({ data: { feedId: f.id, tagId: tag.id } });
    clearPublicCaches();
    const count = async () =>
      (await getCachedTagsWithCounts("anon")).find(
        (t) => t.slug === "cache-tag",
      )?.count;
    expect(await count()).toBe(1);
    const g = await publicFeed("pc-tag-2");
    await prisma.feedTag.create({ data: { feedId: g.id, tagId: tag.id } });
    expect(await count()).toBe(1); // 캐시
    clearPublicCaches();
    expect(await count()).toBe(2);
  });

  test("점검 중엔 캐시와 무관하게 빈 sitemap", async () => {
    const sitemap = (await import("@/app/sitemap")).default;
    const { clearPublicCaches } = await import("@/lib/public-cache");
    clearPublicCaches();
    expect((await sitemap()).length).toBeGreaterThan(0);
    await prisma.siteConfig.upsert({
      where: { id: 1 },
      update: { publicEnabled: false },
      create: { id: 1, publicEnabled: false },
    });
    // getPublicEnabled는 요청 단위 react cache — 테스트에선 매 호출 새로 읽는다
    expect(await sitemap()).toEqual([]);
    await prisma.siteConfig.update({
      where: { id: 1 },
      data: { publicEnabled: true },
    });
  });
});

describe("시리즈 진입 링크 여부도 공개 캐시", () => {
  test("모든 페이지 레이아웃이 매번 훑던 시리즈 확인을 캐시 — 비우면 바로 반영", async () => {
    const { getCachedHasVisibleSeries } = await import("@/lib/series");
    const { clearPublicCaches } = await import("@/lib/public-cache");
    clearPublicCaches();
    const before = await getCachedHasVisibleSeries("anon");
    const s = await prisma.series.create({
      data: { title: "캐시 시리즈", slug: "cache-series" },
    });
    await makeFeed(prisma, {
      slug: "pc-series",
      status: "published",
      visibility: "public",
      seriesId: s.id,
    });
    expect(await getCachedHasVisibleSeries("anon")).toBe(before);
    clearPublicCaches();
    expect(await getCachedHasVisibleSeries("anon")).toBe(true);
  });
});

describe("인기 글 캐시", () => {
  test("역할별 상위 목록을 캐시하고, 숨긴 회원 제외는 캐시 뒤에서 — 비우면 반영", async () => {
    const { getVisibleTopFeeds } = await import("@/lib/feeds");
    const { clearPublicCaches } = await import("@/lib/public-cache");
    const { makeUser } = await import("@/lib/test-factories");
    const author = await makeUser(prisma);
    const hot = await makeFeed(prisma, {
      slug: "pc-hot",
      status: "published",
      visibility: "public",
      viewCount: 999_999,
      authorId: author.id,
      publishedAt: new Date(),
    });
    clearPublicCaches();
    expect((await getVisibleTopFeeds("anon", 5))[0]?.slug).toBe("pc-hot");
    expect(
      (await getVisibleTopFeeds("anon", 5, [author.id])).some(
        (f) => f.slug === "pc-hot",
      ),
    ).toBe(false);
    await prisma.feed.update({ where: { id: hot.id }, data: { viewCount: 0 } });
    const views = async () =>
      (await getVisibleTopFeeds("anon", 60)).find((f) => f.slug === "pc-hot")
        ?.viewCount;
    expect(await views()).toBe(999_999); // 캐시(다시 세지 않음)
    clearPublicCaches();
    expect(await views()).toBe(0);
  });
});
