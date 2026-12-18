// 사이트 전체 검색: 글(블로그·커뮤니티)·시리즈·태그·회원을 한 번에. 뷰어가 볼 수 있는 것만.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeFeed, makeUser } from "@/lib/test-factories";

type Db = (typeof import("@/lib/prisma"))["prisma"];
let m: typeof import("@/lib/search");
let prisma: Db;
let cleanup: () => Promise<void>;
let alice: string;
let muted: string;

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma as Db;
  cleanup = db.cleanup;
  m = await import("@/lib/search");
  alice = (await makeUser(prisma, { nickname: "Alice Kim" })).id;
  muted = (await makeUser(prisma, { nickname: "숨길사람" })).id;
  await makeUser(prisma, { nickname: "alice 대기", status: "pending" });
  const series = await prisma.series.create({
    data: { slug: "react-series", title: "리액트 입문 시리즈" },
  });
  const tag = await prisma.tag.create({
    data: { name: "리액트", slug: "리액트" },
  });
  const post = async (title: string, over: object) => {
    const f = await makeFeed(prisma, { title, status: "published", ...over });
    await prisma.feedTag.create({ data: { feedId: f.id, tagId: tag.id } });
    return f;
  };
  await post("리액트 공개 글", { visibility: "public", seriesId: series.id });
  await post("리액트 회원 글", { visibility: "members", authorId: alice });
  await post("리액트 숨긴 회원 글", { visibility: "members", authorId: muted });
  await post("리액트 비공개 글", { visibility: "private" });
});
afterAll(async () => {
  await cleanup();
});

const titles = (r: { posts: { items: { title: string }[] } }) =>
  r.posts.items.map((p) => p.title).sort();

describe("searchSite", () => {
  test("비회원: 공개 글·시리즈·태그만, 회원 검색은 없음(프로필이 회원 전용)", async () => {
    const r = (await m.searchSite("리액트", { role: "anon" }))!;
    expect(titles(r)).toEqual(["리액트 공개 글"]);
    expect(r.series.map((s) => s.title)).toEqual(["리액트 입문 시리즈"]);
    expect(r.tags.map((t) => t.name)).toEqual(["리액트"]);
    expect(r.members).toBeNull();
  });

  test("회원: 블로그 글과 커뮤니티 글을 함께, 숨긴 회원의 글은 빼고 비공개는 없음", async () => {
    const r = (await m.searchSite("리액트", {
      role: "member",
      mutedIds: [muted],
    }))!;
    expect(titles(r)).toEqual(["리액트 공개 글", "리액트 회원 글"]);
  });

  test("회원 검색: 대소문자·공백 무시(정규화 키), 승인 회원만", async () => {
    const r = (await m.searchSite("ALICEKIM", { role: "member" }))!;
    expect(r.members?.map((u) => u.nickname)).toEqual(["Alice Kim"]);
    const none = (await m.searchSite("alice 대기", { role: "member" }))!;
    expect(none.members).toEqual([]);
  });

  test("빈 검색어·공백뿐이면 아무것도 찾지 않음, 긴 검색어는 잘라서", async () => {
    expect(await m.searchSite("   ", { role: "member" })).toBeNull();
    const long = await m.searchSite("리액트" + " 단어".repeat(200), {
      role: "anon",
    });
    expect(long?.query.length).toBeLessThanOrEqual(100);
  });
});

describe("사이트 검색 비용", () => {
  test("시리즈는 이름이 맞는 것만 글 수를 세고, 태그 글 수 집계는 1분 캐시(검색마다 다시 세지 않음)", async () => {
    const { vi } = await import("vitest");
    const tagSpy = vi.spyOn(prisma.feedTag, "groupBy");
    const feedSpy = vi.spyOn(prisma.feed, "groupBy");
    await prisma.tag.create({
      data: { name: "상관없는태그", slug: "상관없는태그" },
    });
    const r = (await m.searchSite("리액트", { role: "admin" }))!;
    expect(r.tags.map((t) => t.name)).toEqual(["리액트"]);
    expect(r.series.map((s) => s.title)).toEqual(["리액트 입문 시리즈"]);
    for (const c of feedSpy.mock.calls)
      expect(
        (c[0] as { where: { seriesId?: { in?: unknown } } }).where.seriesId?.in,
      ).toBeDefined();
    const tagAggregations = tagSpy.mock.calls.length;
    await m.searchSite("리액", { role: "admin" });
    expect(tagSpy.mock.calls.length).toBe(tagAggregations); // 캐시
    tagSpy.mockRestore();
    feedSpy.mockRestore();
  });
});
