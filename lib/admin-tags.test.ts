import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeFeed } from "@/lib/test-factories";

type M = typeof import("@/lib/admin-tags");
type Prisma = (typeof import("@/lib/prisma"))["prisma"];
let m: M;
let prisma: Prisma;
let cleanup: () => Promise<void>;

beforeAll(async () => {
  const db = await setupTestDb();
  cleanup = db.cleanup;
  prisma = db.prisma as Prisma;
  m = await import("@/lib/admin-tags");
});
afterAll(async () => {
  await cleanup();
});

// 태그 이름들을 붙인 글 하나.
async function feedWith(...tags: string[]) {
  const { setFeedTags } = await import("@/lib/tags");
  const f = await makeFeed(prisma);
  await setFeedTags(f.id, tags);
  return f;
}
const tagOf = (slug: string) =>
  prisma.tag.findUnique({
    where: { slug },
    include: { feedTags: { select: { feedId: true } } },
  });

describe("listTagsAdmin", () => {
  test("글 수 내림차순(초안·숨김 포함 전체), 글 없는 태그도 0으로, 검색", async () => {
    await feedWith("목록A", "목록B");
    await feedWith("목록A");
    await prisma.tag.create({ data: { name: "목록고아", slug: "목록고아" } });
    const { items, total } = await m.listTagsAdmin(1, "목록");
    expect(total).toBe(3);
    expect(items.map((t) => [t.name, t.count])).toEqual([
      ["목록A", 2],
      ["목록B", 1],
      ["목록고아", 0],
    ]);
  });
});

describe("renameTag", () => {
  test("표시명만 바뀌면(같은 slug) 이름만 수정", async () => {
    await feedWith("nextjs");
    const t = (await tagOf("nextjs"))!;
    expect(await m.renameTag(t.id, "NextJS")).toEqual({ ok: true });
    expect((await tagOf("nextjs"))?.name).toBe("NextJS");
  });

  test("slug가 바뀌면 이름·slug 함께 수정, 글 연결 유지", async () => {
    const f = await feedWith("오타태그");
    const t = (await tagOf("오타태그"))!;
    expect(await m.renameTag(t.id, "고친 태그")).toEqual({ ok: true });
    const fixed = await tagOf("고친-태그");
    expect(fixed?.name).toBe("고친 태그");
    expect(fixed?.feedTags.map((x) => x.feedId)).toEqual([f.id]);
  });

  test("이미 있는 태그 이름이면 거부(합치기 안내), 형식 오류 거부", async () => {
    await feedWith("가태그");
    await feedWith("나태그");
    const t = (await tagOf("가태그"))!;
    expect(await m.renameTag(t.id, "나태그")).toEqual({
      ok: false,
      error: "이미 있는 태그입니다. 합치려면 ‘합치기’를 사용하세요.",
    });
    for (const bad of ["", "   ", "쉼표,안됨", "가".repeat(21)])
      expect((await m.renameTag(t.id, bad)).ok).toBe(false);
    expect((await m.renameTag("없는-id", "새이름")).ok).toBe(false);
  });
});

describe("mergeTag", () => {
  test("원본 글을 대상 태그로 옮기고(이미 둘 다 붙은 글은 하나로) 원본 삭제", async () => {
    const onlySrc = await feedWith("합칠원본");
    const both = await feedWith("합칠원본", "합칠대상");
    const onlyDst = await feedWith("합칠대상");
    const src = (await tagOf("합칠원본"))!;
    expect(await m.mergeTag(src.id, "합칠대상")).toEqual({
      ok: true,
      value: { moved: 2, into: "합칠대상" },
    });
    expect(await tagOf("합칠원본")).toBeNull();
    const dst = (await tagOf("합칠대상"))!;
    expect(dst.feedTags.map((x) => x.feedId).sort()).toEqual(
      [onlySrc.id, both.id, onlyDst.id].sort(),
    );
    expect(await prisma.feedTag.count({ where: { feedId: both.id } })).toBe(1);
  });

  test("대상은 slug로 찾음(대소문자·공백 무관), 없는 대상·자기 자신은 거부", async () => {
    await feedWith("Merge Me");
    await feedWith("merge-target");
    const src = (await tagOf("merge-me"))!;
    expect((await m.mergeTag(src.id, "없는 태그")).ok).toBe(false);
    expect(await m.mergeTag(src.id, "MERGE ME")).toEqual({
      ok: false,
      error: "같은 태그로는 합칠 수 없습니다.",
    });
    expect((await m.mergeTag(src.id, " Merge-Target ")).ok).toBe(true);
  });
});

describe("deleteTag / deleteUnusedTags", () => {
  test("삭제하면 글에서도 떼어짐(글은 그대로)", async () => {
    const f = await feedWith("지울태그", "남길태그");
    const t = (await tagOf("지울태그"))!;
    expect(await m.deleteTag(t.id)).toEqual({
      ok: true,
      value: { name: "지울태그", feeds: 1 },
    });
    expect(await tagOf("지울태그")).toBeNull();
    expect(
      await prisma.feed.findUnique({ where: { id: f.id } }),
    ).not.toBeNull();
    expect((await tagOf("남길태그"))?.feedTags).toHaveLength(1);
  });

  test("글 없는 태그만 일괄 삭제하고 개수 반환", async () => {
    await prisma.tag.createMany({
      data: [
        { name: "고아1", slug: "고아1" },
        { name: "고아2", slug: "고아2" },
      ],
    });
    await feedWith("쓰는태그");
    const before = await prisma.tag.count();
    const n = await m.deleteUnusedTags();
    expect(n).toBeGreaterThanOrEqual(2);
    expect(await prisma.tag.count()).toBe(before - n);
    expect(await tagOf("고아1")).toBeNull();
    expect(await tagOf("쓰는태그")).not.toBeNull();
  });
});
