// 회원 내 데이터 내려받기 — 내 글(마크다운 원문)·댓글·저장한 글을 JSON 하나로.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeComment, makeFeed, makeUser } from "@/lib/test-factories";

type Db = (typeof import("@/lib/prisma"))["prisma"];
let prisma: Db;
let cleanup: () => Promise<void>;
let m: typeof import("@/lib/member-export");

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma as Db;
  cleanup = db.cleanup;
  m = await import("@/lib/member-export");
});
afterAll(async () => {
  await cleanup();
});

describe("내 데이터 내려받기", () => {
  test("프로필·내 글(원문·태그)·내 댓글(지운 건 빼고, 가려진 건 표시)·저장한 글 — 남의 것은 안 들어감", async () => {
    const me = await makeUser(prisma, { nickname: "나", bio: "소개" });
    const other = await makeUser(prisma, { nickname: "남" });
    const mine = await makeFeed(prisma, {
      authorId: me.id,
      title: "내 글",
      slug: "my-post",
      content: "# 원문\n\n본문",
      visibility: "members",
    });
    const tag = await prisma.tag.create({
      data: { name: "운동", slug: "운동" },
    });
    await prisma.feedTag.create({ data: { feedId: mine.id, tagId: tag.id } });
    await makeFeed(prisma, {
      authorId: other.id,
      title: "남의 글",
      slug: "others",
    });
    const target = await makeFeed(prisma, {
      title: "관리자 글",
      slug: "admin-post",
    });
    const secret = await makeFeed(prisma, {
      title: "이제 비공개",
      slug: "now-private",
      visibility: "private",
    });
    await makeComment(prisma, target.id, me.id, { content: "좋은 글" });
    await makeComment(prisma, target.id, me.id, {
      content: "가려진 내 댓글",
      hiddenAt: new Date(),
    });
    await makeComment(prisma, target.id, me.id, {
      content: "지운 댓글",
      deletedAt: new Date(),
    });
    await makeComment(prisma, secret.id, me.id, { content: "비공개 글 댓글" });
    await makeComment(prisma, target.id, other.id, { content: "남의 댓글" });
    await prisma.bookmark.create({
      data: { userId: me.id, feedId: target.id },
    });
    await prisma.bookmark.create({
      data: { userId: me.id, feedId: secret.id },
    });

    const data = await m.buildMemberExport(me.id);
    expect(data.profile).toMatchObject({
      nickname: "나",
      bio: "소개",
      email: me.email,
    });
    expect(data.posts).toEqual([
      expect.objectContaining({
        title: "내 글",
        slug: "my-post",
        content: "# 원문\n\n본문",
        visibility: "members",
        tags: ["운동"],
      }),
    ]);
    expect(
      data.comments.map((c) => [c.content, c.hidden, c.post?.slug ?? null]),
    ).toEqual([
      ["좋은 글", false, "admin-post"],
      ["가려진 내 댓글", true, "admin-post"],
      ["비공개 글 댓글", false, null], // 지금 볼 수 없는 글은 제목·주소를 넣지 않음
    ]);
    expect(data.bookmarks).toEqual([
      expect.objectContaining({ title: "관리자 글", slug: "admin-post" }),
    ]);
    expect(typeof data.exportedAt).toBe("string");
  });
});
