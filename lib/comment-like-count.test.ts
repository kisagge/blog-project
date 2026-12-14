// 댓글 좋아요 수를 Comment.likeCount 열로(트리거가 유지). 예전엔 좋아요 수를 표시·정렬할 때마다
// Prisma가 사이트 전체 CommentLike를 집계해(좋아요 160만 건에서 상위 10개 조회 1.4ms → 133ms) 댓글이
// 쌓일수록 모든 글의 댓글 조회가 느려졌다.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeFeed, makeUser } from "@/lib/test-factories";

type Db = (typeof import("@/lib/prisma"))["prisma"];
let prisma: Db;
let cleanup: () => Promise<void>;
let comments: typeof import("@/lib/comments");
let likes: typeof import("@/lib/comment-likes");
let feedId: string;
let users: string[];

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma as Db;
  cleanup = db.cleanup;
  comments = await import("@/lib/comments");
  likes = await import("@/lib/comment-likes");
  feedId = (await makeFeed(prisma, { status: "published" })).id;
  users = [];
  for (let i = 0; i < 3; i++)
    users.push((await makeUser(prisma, { nickname: `좋아요${i}` })).id);
});
afterAll(async () => {
  await cleanup();
});

const comment = (content: string, createdAt: Date) =>
  prisma.comment.create({
    data: { feedId, userId: users[0], content, createdAt },
  });
const countOf = async (id: string) =>
  (await prisma.comment.findUniqueOrThrow({ where: { id } })).likeCount;

describe("Comment.likeCount", () => {
  test("좋아요·취소 시 열이 따라 바뀌고, 토글 결과 수와 같다", async () => {
    const c = await comment("하나", new Date("2026-12-01"));
    const a = await likes.toggleCommentLike(c.id, users[1]);
    const b = await likes.toggleCommentLike(c.id, users[2]);
    expect([a.count, b.count, await countOf(c.id)]).toEqual([1, 2, 2]);
    const off = await likes.toggleCommentLike(c.id, users[1]);
    expect([off.count, await countOf(c.id)]).toEqual([1, 1]);
  });

  test("좋아요를 한꺼번에 지워도(토글이 아닌 일괄 삭제) 수가 맞다", async () => {
    const c = await comment("둘", new Date("2026-12-02"));
    for (const u of users) await likes.toggleCommentLike(c.id, u);
    await prisma.commentLike.deleteMany({
      where: { commentId: c.id, userId: { in: users.slice(0, 2) } },
    });
    expect(await countOf(c.id)).toBe(1);
  });

  test("인기순: 좋아요 많은 순, 같으면 최신순, 삭제된 댓글은 맨 뒤 — 표시 수도 열 값", async () => {
    await prisma.comment.deleteMany({ where: { feedId } });
    const low = await comment("적음", new Date("2026-12-05"));
    const high = await comment("많음", new Date("2026-12-03"));
    const gone = await comment("지움", new Date("2026-12-04"));
    for (const u of users) await likes.toggleCommentLike(high.id, u);
    await likes.toggleCommentLike(low.id, users[0]);
    for (const u of users.slice(0, 2))
      await likes.toggleCommentLike(gone.id, u);
    await prisma.comment.update({
      where: { id: gone.id },
      data: { deletedAt: new Date() },
    });
    const page = await comments.getFeedComments(feedId, { sort: "popular" });
    expect(page.items.map((n) => [n.id, n.likeCount])).toEqual([
      [high.id, 3],
      [low.id, 1],
      [gone.id, 2],
    ]);
  });
});
