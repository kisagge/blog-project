// 회원 차단 — 숨기기(내 화면에서 안 보임)에 더해 서로 댓글·답글·팔로우를 주고받지 못하게.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeFeed, makeUser } from "@/lib/test-factories";

type Prisma = (typeof import("@/lib/prisma"))["prisma"];
let prisma: Prisma;
let cleanup: () => Promise<void>;
let b: typeof import("@/lib/blocks");

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma as Prisma;
  cleanup = db.cleanup;
  b = await import("@/lib/blocks");
});
afterAll(async () => {
  await cleanup();
});

describe("차단·해제", () => {
  test("차단하면 서로의 팔로우가 모두 풀리고, 다시 눌러도 성공, 해제하면 행이 사라짐", async () => {
    const me = await makeUser(prisma);
    const them = await makeUser(prisma);
    await prisma.follow.createMany({
      data: [
        { followerId: me.id, followingId: them.id },
        { followerId: them.id, followingId: me.id },
      ],
    });
    expect(await b.blockUser(me.id, them.id)).toEqual({ ok: true });
    expect(await b.blockUser(me.id, them.id)).toEqual({ ok: true });
    expect(
      await prisma.follow.count({
        where: {
          OR: [
            { followerId: me.id, followingId: them.id },
            { followerId: them.id, followingId: me.id },
          ],
        },
      }),
    ).toBe(0);
    expect(await b.isBlocked(me.id, them.id)).toBe(true);
    expect(await b.isBlocked(them.id, me.id)).toBe(false); // 한쪽 방향 기록
    expect((await b.listBlockedUsers(me.id)).map((u) => u.id)).toEqual([
      them.id,
    ]);
    await b.unblockUser(me.id, them.id);
    expect(await b.isBlocked(me.id, them.id)).toBe(false);
  });

  test("자기 자신·관리자 계정·승인 회원이 아닌 계정은 차단할 수 없음", async () => {
    const me = await makeUser(prisma);
    const admin = await makeUser(prisma, { role: "admin" });
    const pending = await makeUser(prisma, { status: "pending" });
    expect((await b.blockUser(me.id, me.id)).ok).toBe(false);
    expect((await b.blockUser(me.id, admin.id)).ok).toBe(false);
    expect((await b.blockUser(me.id, pending.id)).ok).toBe(false);
  });
});

describe("차단의 효과", () => {
  test("차단한 회원은 숨긴 회원처럼 내 화면에서 빠진다(getMutedIds) — 숨기기 목록에는 섞이지 않음", async () => {
    const me = await makeUser(prisma);
    const them = await makeUser(prisma);
    await b.blockUser(me.id, them.id);
    const { getMutedIds, isMuted, listMutedUsers } =
      await import("@/lib/mutes");
    expect(await getMutedIds(me.id)).toContain(them.id);
    expect(await isMuted(me.id, them.id)).toBe(false); // 숨기기 버튼 상태는 그대로
    expect(await listMutedUsers(me.id)).toEqual([]);
  });

  test("서로 팔로우할 수 없다(어느 쪽이 차단했든)", async () => {
    const me = await makeUser(prisma);
    const them = await makeUser(prisma);
    await b.blockUser(me.id, them.id);
    const { followUser } = await import("@/lib/follows");
    expect((await followUser(them.id, me.id)).ok).toBe(false);
    expect(await followUser(me.id, them.id)).toEqual({
      ok: false,
      error:
        "차단한 회원은 팔로우할 수 없습니다. 차단을 해제하면 다시 할 수 있습니다.",
    });
  });

  test("차단 사이에선 상대 글에 댓글·상대 댓글에 답글을 달 수 없다 — 차단당한 쪽엔 일반 문구", async () => {
    const me = await makeUser(prisma);
    const them = await makeUser(prisma);
    const other = await makeUser(prisma);
    const myPost = await makeFeed(prisma, {
      authorId: me.id,
      status: "published",
    });
    const otherPost = await makeFeed(prisma, {
      authorId: other.id,
      status: "published",
    });
    const myComment = await prisma.comment.create({
      data: { feedId: otherPost.id, userId: me.id, content: "내 댓글" },
    });
    const theirPost = await makeFeed(prisma, {
      authorId: them.id,
      status: "published",
    });
    await b.blockUser(me.id, them.id);
    const { addComment } = await import("@/lib/comments");
    expect(
      await addComment({ feedId: myPost.id, userId: them.id, content: "댓글" }),
    ).toEqual({
      ok: false,
      error: "이 글에는 댓글을 달 수 없습니다.",
    });
    expect(
      await addComment({
        feedId: otherPost.id,
        userId: them.id,
        content: "답글",
        parentId: myComment.id,
      }),
    ).toEqual({ ok: false, error: "이 댓글에는 답글을 달 수 없습니다." });
    expect(
      await addComment({
        feedId: theirPost.id,
        userId: me.id,
        content: "내가",
      }),
    ).toEqual({
      ok: false,
      error:
        "차단한 회원과는 댓글을 주고받을 수 없습니다. 차단을 해제하면 다시 할 수 있습니다.",
    });
    // 남의 글에 최상위 댓글은 그대로 가능(차단은 두 사람 사이만)
    expect(
      (
        await addComment({
          feedId: otherPost.id,
          userId: them.id,
          content: "다른 글",
        })
      ).ok,
    ).toBe(true);
  });

  test("알림: 차단 사이의 답글·멘션 알림은 어느 방향으로도 가지 않음", async () => {
    const me = await makeUser(prisma, { nickname: "차단자" });
    const them = await makeUser(prisma, { nickname: "피차단" });
    const post = await makeFeed(prisma, {
      status: "published",
      slug: "blk-notify",
    });
    await b.blockUser(me.id, them.id);
    const n = await import("@/lib/notifications");
    const c = await prisma.comment.create({
      data: { feedId: post.id, userId: them.id, content: "@차단자 안녕" },
    });
    await n.notifyCommentMention({
      content: "@차단자 안녕",
      commentId: c.id,
      slug: post.slug,
      fromUserId: them.id,
      fromNickname: "피차단",
    });
    const c2 = await prisma.comment.create({
      data: { feedId: post.id, userId: me.id, content: "@피차단 안녕" },
    });
    await n.notifyCommentMention({
      content: "@피차단 안녕",
      commentId: c2.id,
      slug: post.slug,
      fromUserId: me.id,
      fromNickname: "차단자",
    });
    expect(
      await prisma.notification.count({
        where: { userId: { in: [me.id, them.id] } },
      }),
    ).toBe(0);
  });
});

describe("차단 사이 — 수정·반응", () => {
  test("차단된 뒤엔 상대 글·상대 댓글 아래 달아 둔 예전 댓글을 고칠 수 없다", async () => {
    const me = await makeUser(prisma);
    const them = await makeUser(prisma);
    const myPost = await makeFeed(prisma, {
      authorId: me.id,
      status: "published",
    });
    const old = await prisma.comment.create({
      data: { feedId: myPost.id, userId: them.id, content: "예전 댓글" },
    });
    const otherPost = await makeFeed(prisma, { status: "published" });
    const myComment = await prisma.comment.create({
      data: { feedId: otherPost.id, userId: me.id, content: "내 댓글" },
    });
    const oldReply = await prisma.comment.create({
      data: {
        feedId: otherPost.id,
        userId: them.id,
        content: "예전 답글",
        parentId: myComment.id,
      },
    });
    await b.blockUser(me.id, them.id);
    const { editComment } = await import("@/lib/comments");
    expect(await editComment(old.id, them.id, "바꾼 내용")).toEqual({
      ok: false,
      error: "수정할 수 없는 댓글입니다.",
    });
    expect(await editComment(oldReply.id, them.id, "바꾼 답글")).toEqual({
      ok: false,
      error: "수정할 수 없는 댓글입니다.",
    });
    expect(
      (await prisma.comment.findUniqueOrThrow({ where: { id: old.id } }))
        .content,
    ).toBe("예전 댓글");
  });

  test("차단 사이엔 좋아요·리액션을 새로 누를 수 없고, 차단 전에 누른 것은 취소할 수 있다", async () => {
    const me = await makeUser(prisma);
    const them = await makeUser(prisma);
    const myPost = await makeFeed(prisma, {
      authorId: me.id,
      status: "published",
    });
    const myComment = await prisma.comment.create({
      data: { feedId: myPost.id, userId: me.id, content: "내 댓글" },
    });
    const { toggleLike } = await import("@/lib/likes");
    const { toggleFeedReaction } = await import("@/lib/feed-reactions");
    const { toggleCommentLike } = await import("@/lib/comment-likes");
    const { toggleCommentReaction } = await import("@/lib/comment-reactions");
    expect(await toggleLike(myPost.id, them.id)).toEqual({
      liked: true,
      count: 1,
    }); // 차단 전
    await b.blockUser(me.id, them.id);
    expect(await toggleFeedReaction(myPost.id, them.id, "👍")).toEqual({
      reacted: false,
      count: 0,
    });
    expect(await toggleCommentLike(myComment.id, them.id)).toEqual({
      liked: false,
      count: 0,
    });
    expect(await toggleCommentReaction(myComment.id, them.id, "👍")).toEqual({
      reacted: false,
      count: 0,
    });
    expect(await toggleLike(myPost.id, them.id)).toEqual({
      liked: false,
      count: 0,
    }); // 취소는 됨
    expect(await toggleLike(myPost.id, them.id)).toEqual({
      liked: false,
      count: 0,
    }); // 다시 누르기는 안 됨
  });
});
