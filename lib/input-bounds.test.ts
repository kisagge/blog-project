// 공개 입력의 경계·경합: 피드 검색 입력 범위, 댓글 삭제 중 들어온 답글.
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeComment, makeFeed, makeUser } from "@/lib/test-factories";

type Db = (typeof import("@/lib/prisma"))["prisma"];
let feeds: typeof import("@/lib/feeds");
let comments: typeof import("@/lib/comments");
let prisma: Db;
let cleanup: () => Promise<void>;
let user: string;

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma as Db;
  cleanup = db.cleanup;
  feeds = await import("@/lib/feeds");
  comments = await import("@/lib/comments");
  user = (await makeUser(prisma)).id;
  for (let i = 0; i < 3; i++)
    await makeFeed(prisma, {
      title: `검색 대상 글 ${i}`,
      content: "본문 내용",
    });
});
afterAll(async () => {
  await cleanup();
});

describe("searchFeeds 입력 범위", () => {
  test("아주 긴 검색어(수천 자·수백 단어)도 앞부분만 써서 오류 없이 처리", async () => {
    const huge = Array.from({ length: 800 }, (_, i) => `단어${i}`).join(" ");
    expect(huge.length).toBeGreaterThan(4000);
    const spy = vi.spyOn(prisma, "$queryRawUnsafe");
    await expect(
      feeds.searchFeeds({ q: huge, role: "anon" }),
    ).resolves.toBeTruthy();
    // FTS 식은 상한 안의 토큰만(수백 개 AND 체인으로 DB를 붙잡지 않게)
    const expr = String(spy.mock.calls.at(-1)?.[1] ?? "");
    expect(expr.split(" AND ").length).toBeLessThanOrEqual(
      feeds.MAX_SEARCH_TOKENS,
    );
    spy.mockRestore();
  });

  test("음수·소수·NaN·엄청 큰 skip은 오류 대신 범위 안으로(음수·NaN은 처음부터)", async () => {
    const first = await feeds.searchFeeds({ role: "anon" });
    for (const skip of [-5, Number.NaN, 2.7])
      expect(
        (await feeds.searchFeeds({ skip, role: "anon" })).items.map(
          (f) => f.id,
        ),
      ).toEqual(first.items.map((f) => f.id));
    await expect(
      feeds.searchFeeds({ skip: 1e12, role: "anon" }),
    ).resolves.toMatchObject({
      items: [],
      hasMore: false,
    });
  });
});

describe("댓글 삭제 중 들어온 답글", () => {
  test("답글 없음을 확인한 직후 다른 회원이 답글을 달면, 완전 삭제 대신 삭제 표시(답글 보존)", async () => {
    const feed = await makeFeed(prisma);
    const parent = await makeComment(prisma, feed.id, user, {
      content: "부모",
    });
    const other = (await makeUser(prisma)).id;
    // 삭제 함수가 댓글을 읽은 바로 뒤에 답글이 생기는 상황을 재현
    const orig = prisma.comment.findUnique.bind(prisma.comment);
    const spy = vi
      .spyOn(prisma.comment, "findUnique")
      .mockImplementationOnce((async (args: Parameters<typeof orig>[0]) => {
        const row = await orig(args);
        await prisma.comment.create({
          data: {
            feedId: feed.id,
            userId: other,
            content: "막 단 답글",
            parentId: parent.id,
          },
        });
        return row;
      }) as never);
    expect(await comments.deleteComment(parent.id, user)).toEqual({
      ok: true,
      parentId: null,
    });
    spy.mockRestore();
    expect(await prisma.comment.count({ where: { parentId: parent.id } })).toBe(
      1,
    ); // 답글 살아 있음
    expect(
      (await prisma.comment.findUnique({ where: { id: parent.id } }))
        ?.deletedAt,
    ).not.toBeNull();
  });

  test("답글이 없으면 그대로 완전 삭제", async () => {
    const feed = await makeFeed(prisma);
    const solo = await makeComment(prisma, feed.id, user, { content: "혼자" });
    expect(await comments.deleteComment(solo.id, user)).toEqual({
      ok: true,
      parentId: null,
    });
    expect(
      await prisma.comment.findUnique({ where: { id: solo.id } }),
    ).toBeNull();
  });
});
