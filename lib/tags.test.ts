import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeFeed } from "@/lib/test-factories";

type M = typeof import("@/lib/tags");
type Prisma = (typeof import("@/lib/prisma"))["prisma"];
let m: M;
let prisma: Prisma;
let cleanup: () => Promise<void>;

beforeAll(async () => {
  const db = await setupTestDb();
  cleanup = db.cleanup;
  prisma = db.prisma as Prisma;
  m = await import("@/lib/tags");
});
afterAll(async () => {
  await cleanup();
});

describe("slugifyTag / parseTags", () => {
  test("slug 정규화(한글 보존, 공백→하이픈, 소문자)", () => {
    expect(m.slugifyTag("개발 후기")).toBe("개발-후기");
    expect(m.slugifyTag("  Dev Log  ")).toBe("dev-log");
    expect(m.slugifyTag("던파")).toBe("던파");
  });

  test("parseTags: 중복(slug) 제거·빈값·초과길이 제외", () => {
    expect(m.parseTags("던파, 던파 , ,개발")).toEqual(["던파", "개발"]);
    expect(m.parseTags(`a, ${"x".repeat(21)}, b`)).toEqual(["a", "b"]);
    expect(m.parseTags("Dev, dev")).toEqual(["Dev"]); // ASCII 대소문자 병합
  });

  test("parseTags: 최대 5개로 잘라냄", () => {
    expect(m.parseTags("1,2,3,4,5,6,7")).toEqual(["1", "2", "3", "4", "5"]);
  });

  test("slugifyTag: 자모 분해형(NFD) 한글을 NFC로 정규화", () => {
    const nfd = "안녕".normalize("NFD");
    expect(nfd).not.toBe("안녕"); // sanity: NFD는 NFC와 다른 바이트열
    expect(m.slugifyTag(nfd)).toBe("안녕"); // NFC로 통일
    expect(m.slugifyTag(nfd).normalize("NFC")).toBe(m.slugifyTag(nfd));
  });

  test("tagSlugVariants: 한글은 NFC·NFD 두 형태, ASCII는 1개", () => {
    const v = m.tagSlugVariants("안녕");
    expect(v).toHaveLength(2);
    expect(v).toContain("안녕".normalize("NFC"));
    expect(v).toContain("안녕".normalize("NFD"));
    expect(m.tagSlugVariants("dev")).toEqual(["dev"]);
  });

  test("tagSlugVariants: URL 인코딩 입력을 디코딩해 매칭", () => {
    // Next가 [slug]를 디코딩 안 하고 넘기는 케이스(%EC%95%88%EB%85%95 = 안녕)
    expect(m.tagSlugVariants("%EC%95%88%EB%85%95")).toContain(
      "안녕".normalize("NFC"),
    );
    // 잘못된 인코딩('%' 단독)은 원본 유지(throw 안 함)
    expect(m.tagSlugVariants("100%")).toEqual(["100%"]);
  });
});

describe("setFeedTags", () => {
  test("태그 생성·교체, 같은 slug는 Tag 1행 공유", async () => {
    const f1 = await makeFeed(prisma);
    const f2 = await makeFeed(prisma);

    await m.setFeedTags(f1.id, ["던파", "후기"]);
    await m.setFeedTags(f2.id, ["던파"]); // 같은 slug 재사용

    // Tag는 던파/후기 2개만(중복 생성 안 함)
    expect(await prisma.tag.count()).toBe(2);
    expect(await prisma.feedTag.count({ where: { feedId: f1.id } })).toBe(2);
    expect(await prisma.feedTag.count({ where: { feedId: f2.id } })).toBe(1);

    // 교체: f1 태그를 다른 집합으로
    await m.setFeedTags(f1.id, ["일상"]);
    const f1tags = await prisma.feedTag.findMany({
      where: { feedId: f1.id },
      select: { tag: { select: { slug: true } } },
    });
    expect(f1tags.map((t) => t.tag.slug)).toEqual(["일상"]);
    // 던파 Tag는 f2가 아직 쓰므로 잔존
    expect(
      await prisma.tag.findUnique({ where: { slug: "던파" } }),
    ).not.toBeNull();
  });

  test("빈 배열이면 태그 전부 제거", async () => {
    const f = await makeFeed(prisma);
    await m.setFeedTags(f.id, ["a", "b"]);
    await m.setFeedTags(f.id, []);
    expect(await prisma.feedTag.count({ where: { feedId: f.id } })).toBe(0);
  });
});

describe("getTagsWithCounts", () => {
  test("가시 글 태그만 글 수와 함께, 비공개/숨김/초안 제외, 글 수 내림차순", async () => {
    const pub1 = await makeFeed(prisma, { visibility: "public" });
    const pub2 = await makeFeed(prisma, { visibility: "public" });
    const mem = await makeFeed(prisma, { visibility: "members" });
    const hidden = await makeFeed(prisma, {
      visibility: "public",
      hiddenAt: new Date(),
    });
    const draft = await makeFeed(prisma, {
      visibility: "public",
      status: "draft",
    });
    await m.setFeedTags(pub1.id, ["디스공개"]);
    await m.setFeedTags(pub2.id, ["디스공개"]); // 같은 태그 2건
    await m.setFeedTags(mem.id, ["디스회원"]);
    await m.setFeedTags(hidden.id, ["디스숨김"]);
    await m.setFeedTags(draft.id, ["디스초안"]);

    const anon = await m.getTagsWithCounts("anon");
    const aCount = Object.fromEntries(anon.map((t) => [t.slug, t.count]));
    expect(aCount["디스공개"]).toBe(2);
    expect(aCount["디스회원"]).toBeUndefined(); // 회원공개 제외
    expect(aCount["디스숨김"]).toBeUndefined(); // 신고 숨김 제외
    expect(aCount["디스초안"]).toBeUndefined(); // 초안 제외

    const member = await m.getTagsWithCounts("member");
    const mCount = Object.fromEntries(member.map((t) => [t.slug, t.count]));
    expect(mCount["디스회원"]).toBe(1); // 회원에겐 보임
    // 내림차순: 디스공개(2)가 디스회원(1)보다 앞.
    const iPub = member.findIndex((t) => t.slug === "디스공개");
    const iMem = member.findIndex((t) => t.slug === "디스회원");
    expect(iPub).toBeLessThan(iMem);
  });

  test("author='member' 스코프 + limit: 회원 글 태그만(커뮤니티), 관리자 태그 제외", async () => {
    const { makeUser } = await import("@/lib/test-factories");
    const u = await makeUser(prisma);
    const memberPost = await makeFeed(prisma, {
      visibility: "members",
      status: "published",
      authorId: u.id,
    });
    const adminPost = await makeFeed(prisma, { visibility: "public" }); // authorId null=관리자
    await m.setFeedTags(memberPost.id, ["커뮤태그"]);
    await m.setFeedTags(adminPost.id, ["관리자태그"]);

    const community = await m.getTagsWithCounts("member", { author: "member" });
    const slugs = community.map((t) => t.slug);
    expect(slugs).toContain("커뮤태그");
    expect(slugs).not.toContain("관리자태그"); // 관리자 글 태그 제외

    // limit: 상위 N개로 자름.
    const limited = await m.getTagsWithCounts("member", {
      author: "member",
      limit: 1,
    });
    expect(limited).toHaveLength(1);
  });
});

describe("getTagBySlug / getPublicTagSlugs", () => {
  test("getTagBySlug: 존재하는 slug는 표시명, 없으면 null", async () => {
    const f = await makeFeed(prisma, { visibility: "public" });
    await m.setFeedTags(f.id, ["바이슬러그"]);
    expect(await m.getTagBySlug("바이슬러그")).toEqual({
      name: "바이슬러그",
      slug: "바이슬러그",
    });
    expect(await m.getTagBySlug("없는슬러그zzz")).toBeNull();
  });

  test("getTagBySlug: NFD로 저장된 한글 슬러그를 NFC 요청으로도 찾음(태그 404 회귀 방지)", async () => {
    // 과거 NFD로 저장된 레거시 태그를 직접 삽입(slugifyTag를 거치지 않음).
    const f = await makeFeed(prisma, { visibility: "public" });
    const nfd = "옛한글".normalize("NFD");
    const nfc = "옛한글".normalize("NFC");
    expect(nfd).not.toBe(nfc);
    const tag = await prisma.tag.create({
      data: { name: "옛한글", slug: nfd },
    });
    await prisma.feedTag.create({ data: { feedId: f.id, tagId: tag.id } });
    // Next가 요청 경로를 NFC로 정규화해 NFC로 들어와도 NFD 저장분을 찾는다.
    expect(await m.getTagBySlug(nfc)).not.toBeNull();
    expect(await m.getTagBySlug(nfd)).not.toBeNull();
  });

  test("getTagBySlug: URL 인코딩 한글 슬러그(%..)를 디코딩해 찾음(라우트 파라미터 미디코딩 회귀 방지)", async () => {
    const f = await makeFeed(prisma, { visibility: "public" });
    await m.setFeedTags(f.id, ["안녕"]); // NFC로 저장
    // Next 동적 라우트는 [slug]를 디코딩 없이 넘긴다 → %EC%95%88%EB%85%95 그대로 조회돼도 찾아야 한다.
    expect(await m.getTagBySlug("%EC%95%88%EB%85%95")).toEqual({
      name: "안녕",
      slug: "안녕",
    });
  });

  test("getPublicTagSlugs: 전체공개 글 있는 태그만(회원공개·비공개 제외)", async () => {
    const pub = await makeFeed(prisma, { visibility: "public" });
    const mem = await makeFeed(prisma, { visibility: "members" });
    await m.setFeedTags(pub.id, ["퍼블릭전용"]);
    await m.setFeedTags(mem.id, ["멤버전용태그"]);
    const slugs = await m.getPublicTagSlugs();
    expect(slugs).toContain("퍼블릭전용");
    expect(slugs).not.toContain("멤버전용태그");
  });
});

describe("커뮤니티 태그 칩 캐시", () => {
  test("짧은 시간 안의 반복 요청은 다시 집계하지 않는다(커뮤니티 방문마다 전체 태그 집계 → 1분 캐시)", async () => {
    const { vi } = await import("vitest");
    const spy = vi.spyOn(prisma.feedTag, "groupBy");
    const a = await m.getCommunityTagChips("member");
    const b = await m.getCommunityTagChips("member");
    expect(b).toEqual(a);
    expect(spy).toHaveBeenCalledTimes(1);
    await m.getCommunityTagChips("admin"); // 역할마다 따로
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });
});
