// 댓글 링크(?c=)가 첫 페이지 밖일 때 그 스레드(상위+답글)를 따로 불러오기.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeComment, makeFeed, makeUser } from "@/lib/test-factories";

type Db = (typeof import("@/lib/prisma"))["prisma"];
let m: typeof import("@/lib/comments");
let prisma: Db;
let cleanup: () => Promise<void>;
let feedId: string;
let otherFeedId: string;
let user: string;

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma as Db;
  cleanup = db.cleanup;
  m = await import("@/lib/comments");
  user = (await makeUser(prisma)).id;
  feedId = (await makeFeed(prisma)).id;
  otherFeedId = (await makeFeed(prisma)).id;
});
afterAll(async () => {
  await cleanup();
});

describe("linkedCommentThread", () => {
  test("첫 페이지 밖의 답글 링크 → 그 상위 댓글과 답글 전체(시간순)", async () => {
    const old = await makeComment(prisma, feedId, user, {
      content: "오래된 상위",
      createdAt: new Date("2026-01-01"),
    });
    // 답글은 (시각, id) 순 — 같은 밀리초면 id 순이 되므로 시각을 벌린다.
    const r1 = await makeComment(prisma, feedId, user, {
      content: "답1",
      parentId: old.id,
      createdAt: new Date("2026-01-02"),
    });
    await makeComment(prisma, feedId, user, {
      content: "답2",
      parentId: old.id,
      createdAt: new Date("2026-01-03"),
    });
    // 첫 페이지(최신순 25개)를 새 댓글로 채움
    for (let i = 0; i < m.COMMENT_PAGE_SIZE; i++)
      await makeComment(prisma, feedId, user, { content: `새 ${i}` });
    const page = await m.getFeedComments(feedId, { sort: "newest" });
    expect(page.items.some((c) => c.id === old.id)).toBe(false);

    const thread = await m.linkedCommentThread(feedId, page.items, r1.id);
    expect(thread?.id).toBe(old.id);
    expect(thread?.replies.map((r) => r.content)).toEqual(["답1", "답2"]);
  });

  test("이미 첫 페이지에 있으면(상위·답글 모두) 따로 불러오지 않음", async () => {
    const page = await m.getFeedComments(feedId, { sort: "newest" });
    expect(
      await m.linkedCommentThread(feedId, page.items, page.items[0].id),
    ).toBeNull();
  });

  test("다른 글의 댓글·없는 id·링크 없음은 null(다른 글 댓글이 섞여 보이지 않게)", async () => {
    const elsewhere = await makeComment(prisma, otherFeedId, user, {
      content: "다른 글",
    });
    expect(await m.linkedCommentThread(feedId, [], elsewhere.id)).toBeNull();
    expect(await m.linkedCommentThread(feedId, [], "nope")).toBeNull();
    expect(await m.linkedCommentThread(feedId, [], undefined)).toBeNull();
  });

  test("숨김·삭제 댓글도 자리는 보여 주되 본문은 비움(목록과 같은 기준)", async () => {
    const hidden = await makeComment(prisma, feedId, user, {
      content: "가려진 말",
      hiddenAt: new Date(),
      createdAt: new Date("2025-01-01"),
    });
    const thread = await m.linkedCommentThread(feedId, [], hidden.id);
    expect(thread).toMatchObject({ id: hidden.id, hidden: true });
    expect(thread?.content).not.toContain("가려진 말");
  });
});
