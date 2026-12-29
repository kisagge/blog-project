import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";

type Mod = typeof import("@/lib/comments");
let m: Mod;
let prisma: import("@/app/generated/prisma/client").PrismaClient;
let cleanup: () => Promise<void>;
let feedId: string;
let alice: string;
let bob: string;

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma;
  cleanup = db.cleanup;
  const feed = await prisma.feed.create({
    data: { slug: "f1", title: "F", content: "c", visibility: "public" },
  });
  feedId = feed.id;
  const a = await prisma.user.create({
    data: {
      email: "a@x.com",
      nickname: "앨리스",
      passwordHash: "-",
      status: "approved",
    },
  });
  const b = await prisma.user.create({
    data: {
      email: "b@x.com",
      nickname: "밥",
      passwordHash: "-",
      status: "approved",
    },
  });
  alice = a.id;
  bob = b.id;
  m = await import("@/lib/comments");
});
afterAll(async () => {
  await cleanup();
});

describe("comments", () => {
  test("상위 댓글 생성 + 트리 조회", async () => {
    const r = await m.addComment({ feedId, userId: alice, content: "안녕" });
    expect(r.ok).toBe(true);
    const { items, total } = await m.getFeedComments(feedId);
    expect(items).toHaveLength(1);
    expect(total).toBe(1);
    expect(items[0].nickname).toBe("앨리스");
    expect(items[0].replies).toHaveLength(0);
  });
  test("authorRole: 회원 댓글은 member, 관리자 댓글은 admin", async () => {
    const f = await prisma.feed.create({
      data: { slug: "fr", title: "FR", content: "c", visibility: "public" },
    });
    const adminU = await prisma.user.create({
      data: {
        email: "admin2@x.com",
        nickname: "관리",
        passwordHash: "-",
        status: "approved",
        role: "admin",
      },
    });
    await m.addComment({ feedId: f.id, userId: alice, content: "회원댓글" });
    await m.addComment({
      feedId: f.id,
      userId: adminU.id,
      content: "관리자댓글",
    });
    const byContent = new Map(
      (await m.getFeedComments(f.id, { sort: "newest" })).items.map((c) => [
        c.content,
        c.authorRole,
      ]),
    );
    expect(byContent.get("회원댓글")).toBe("member");
    expect(byContent.get("관리자댓글")).toBe("admin");
  });

  test("대댓글(2뎁스)은 허용", async () => {
    const top = (await m.getFeedComments(feedId)).items[0];
    const r = await m.addComment({
      feedId,
      userId: bob,
      content: "답글",
      parentId: top.id,
    });
    expect(r.ok).toBe(true);
    const { items } = await m.getFeedComments(feedId);
    expect(items[0].replies).toHaveLength(1);
    expect(items[0].replies[0].nickname).toBe("밥");
  });
  test("대댓글에 답글(3뎁스)은 거부", async () => {
    const reply = (await m.getFeedComments(feedId)).items[0].replies[0];
    const r = await m.addComment({
      feedId,
      userId: alice,
      content: "x",
      parentId: reply.id,
    });
    expect(r).toEqual({
      ok: false,
      error: "대댓글에는 답글을 달 수 없습니다.",
    });
  });
  test("타인 댓글 삭제 거부, 본인은 허용", async () => {
    const top = (await m.getFeedComments(feedId)).items[0];
    expect(await m.deleteComment(top.id, bob)).toEqual({
      ok: false,
      error: "삭제 권한이 없습니다.",
    });
    expect((await m.deleteComment(top.id, alice)).ok).toBe(true);
    const { items } = await m.getFeedComments(feedId);
    expect(items[0].deleted).toBe(true);
    expect(items[0].replies).toHaveLength(1);
  });
  test("admin은 모든 댓글 삭제 가능(isAdmin)", async () => {
    const r = await m.addComment({ feedId, userId: alice, content: "또" });
    const id = (r as { ok: true; id: string }).id;
    expect((await m.deleteComment(id, bob, true)).ok).toBe(true);
    const { items } = await m.getFeedComments(feedId);
    expect(items.some((c) => c.id === id)).toBe(false);
  });

  test("인기순 정렬: 좋아요 많은 상위 댓글이 먼저, 대댓글은 시간순 유지", async () => {
    const cl = await import("@/lib/comment-likes");
    const f2 = await prisma.feed.create({
      data: { slug: "f2", title: "F2", content: "c", visibility: "public" },
    });
    const older = (await m.addComment({
      feedId: f2.id,
      userId: alice,
      content: "오래된-인기",
    })) as { ok: true; id: string };
    const newer = (await m.addComment({
      feedId: f2.id,
      userId: bob,
      content: "최신-비인기",
    })) as { ok: true; id: string };
    // 명시적 시각으로 결정적 정렬(생성 시각 동률로 인한 플레이크 방지).
    await prisma.comment.update({
      where: { id: older.id },
      data: { createdAt: new Date(2026, 0, 1) },
    });
    await prisma.comment.update({
      where: { id: newer.id },
      data: { createdAt: new Date(2026, 0, 2) },
    });
    await m.addComment({
      feedId: f2.id,
      userId: alice,
      content: "답1",
      parentId: older.id,
    });
    await m.addComment({
      feedId: f2.id,
      userId: bob,
      content: "답2",
      parentId: older.id,
    });
    // 답글은 (시각, id) 순 — 같은 밀리초에 들어가면 id 순이 되므로 시각을 분명히 벌린다(전체 실행에서 실제로 겹쳤다).
    for (const [content, at] of [
      ["답1", new Date(2026, 0, 3)],
      ["답2", new Date(2026, 0, 4)],
    ] as const)
      await prisma.comment.updateMany({
        where: { feedId: f2.id, content },
        data: { createdAt: at },
      });
    await cl.toggleCommentLike(older.id, alice);
    await cl.toggleCommentLike(older.id, bob);

    const popular = await m.getFeedComments(f2.id, { sort: "popular" });
    expect(popular.items.map((c) => c.content)).toEqual([
      "오래된-인기",
      "최신-비인기",
    ]);
    expect(popular.items[0].replies.map((r) => r.content)).toEqual([
      "답1",
      "답2",
    ]);

    const newest = await m.getFeedComments(f2.id, { sort: "newest" });
    expect(newest.items.map((c) => c.content)).toEqual([
      "최신-비인기",
      "오래된-인기",
    ]);
  });

  test("인기순: 소프트 삭제된 댓글은 좋아요가 많아도 하단으로", async () => {
    const cl = await import("@/lib/comment-likes");
    const f4 = await prisma.feed.create({
      data: { slug: "f4", title: "F4", content: "c", visibility: "public" },
    });
    // A: 좋아요 2 + 답글 보유 → 소프트 삭제 대상
    const a = (await m.addComment({
      feedId: f4.id,
      userId: alice,
      content: "삭제될-인기",
    })) as { ok: true; id: string };
    await m.addComment({
      feedId: f4.id,
      userId: bob,
      content: "답",
      parentId: a.id,
    });
    // B: 좋아요 1, 미삭제
    const b = (await m.addComment({
      feedId: f4.id,
      userId: bob,
      content: "살아있는",
    })) as { ok: true; id: string };
    await cl.toggleCommentLike(a.id, alice);
    await cl.toggleCommentLike(a.id, bob);
    await cl.toggleCommentLike(b.id, alice);
    await m.deleteComment(a.id, alice); // 답글 있어 soft delete

    const popular = await m.getFeedComments(f4.id, { sort: "popular" });
    // 좋아요는 A(2) > B(1)이지만, 삭제된 A는 하단.
    expect(popular.items.map((c) => c.id)).toEqual([b.id, a.id]);
    expect(popular.items[0].content).toBe("살아있는");
    expect(popular.items[1].deleted).toBe(true);
    expect(popular.items[1].content).toBe(""); // 삭제 → 본문 비움
  });

  test("페이지네이션: skip/take로 상위 댓글 분할, total은 전체", async () => {
    const f3 = await prisma.feed.create({
      data: { slug: "f3", title: "F3", content: "c", visibility: "public" },
    });
    for (let i = 0; i < 30; i++) {
      await m.addComment({ feedId: f3.id, userId: alice, content: `c${i}` });
    }
    const p1 = await m.getFeedComments(f3.id, { sort: "newest", take: 25 });
    expect(p1.items).toHaveLength(25);
    expect(p1.total).toBe(30);
    const p2 = await m.getFeedComments(f3.id, {
      sort: "newest",
      skip: 25,
      take: 25,
    });
    expect(p2.items).toHaveLength(5);
    expect(p2.total).toBe(30);
  });

  test("editComment: 작성자 수정 성공(content 변경 + edited 표시)", async () => {
    const f = await prisma.feed.create({
      data: { slug: "fe", title: "FE", content: "c", visibility: "public" },
    });
    const r = await m.addComment({
      feedId: f.id,
      userId: alice,
      content: "원본",
    });
    const id = (r as { ok: true; id: string }).id;
    const res = await m.editComment(id, alice, "  고친 내용  ");
    expect(res).toEqual({ ok: true, content: "고친 내용" }); // trim
    const { items } = await m.getFeedComments(f.id);
    expect(items[0].content).toBe("고친 내용");
    expect(items[0].edited).toBe(true);
  });

  test("editComment: 비작성자·빈내용·삭제 댓글은 거부", async () => {
    const f = await prisma.feed.create({
      data: { slug: "fe2", title: "FE2", content: "c", visibility: "public" },
    });
    const r = await m.addComment({
      feedId: f.id,
      userId: alice,
      content: "내것",
    });
    const id = (r as { ok: true; id: string }).id;
    // 비작성자
    expect(await m.editComment(id, bob, "탈취")).toEqual({
      ok: false,
      error: "수정 권한이 없습니다.",
    });
    // 빈 내용
    expect((await m.editComment(id, alice, "   ")).ok).toBe(false);
    // 삭제(답글 없으니 hard delete) 후엔 못 찾음
    await m.deleteComment(id, alice);
    expect((await m.editComment(id, alice, "x")).ok).toBe(false);
  });
});

describe("getCommentsByUser", () => {
  test("회원 댓글: 삭제 제외·피드정보·최신순·take 상한", async () => {
    const u = (
      await prisma.user.create({
        data: {
          email: "cu@x.com",
          nickname: "씨유",
          passwordHash: "-",
          status: "approved",
        },
      })
    ).id;
    await prisma.comment.create({
      data: {
        feedId,
        userId: u,
        content: "첫",
        createdAt: new Date(2026, 0, 1),
      },
    });
    await prisma.comment.create({
      data: {
        feedId,
        userId: u,
        content: "둘",
        createdAt: new Date(2026, 0, 2),
      },
    });
    await prisma.comment.create({
      data: {
        feedId,
        userId: u,
        content: "삭제됨",
        createdAt: new Date(2026, 0, 3),
        deletedAt: new Date(),
      },
    });

    const { items: list } = await m.getCommentsByUser(u, 20);
    expect(list.map((c) => c.content)).toEqual(["둘", "첫"]); // 최신순, 삭제 제외
    expect(list[0].feed.slug).toBe("f1");
    expect(list[0].feed.title).toBe("F");
    expect((await m.getCommentsByUser(u, 1)).items).toHaveLength(1); // take 상한
  });

  test("숨김 댓글은 hidden=true·content 비움, 프로필에서 제외", async () => {
    const f = await prisma.feed.create({
      data: { slug: "hid", title: "H", content: "c", visibility: "public" },
    });
    const r = await m.addComment({
      feedId: f.id,
      userId: alice,
      content: "가려질 댓글",
    });
    const id = (r as { ok: true; id: string }).id;
    await prisma.comment.update({
      where: { id },
      data: { hiddenAt: new Date() },
    });
    const { items } = await m.getFeedComments(f.id);
    expect(items[0].hidden).toBe(true);
    expect(items[0].content).toBe(""); // 본문 비움
    // 작성자 프로필 "최근 댓글"에서도 제외
    const { items: profile } = await m.getCommentsByUser(alice, 50);
    expect(profile.some((x) => x.id === id)).toBe(false);
  });

  test("비공개·초안 피드의 댓글은 제외(피드 제목 노출 방지)", async () => {
    const u = (
      await prisma.user.create({
        data: {
          email: "leak@x.com",
          nickname: "리크",
          passwordHash: "-",
          status: "approved",
        },
      })
    ).id;
    const priv = await prisma.feed.create({
      data: {
        slug: "secret",
        title: "비밀",
        content: "c",
        visibility: "private",
      },
    });
    const draft = await prisma.feed.create({
      data: {
        slug: "wip",
        title: "초안",
        content: "c",
        visibility: "members",
        status: "draft",
      },
    });
    const open = await prisma.feed.create({
      data: {
        slug: "open",
        title: "공개",
        content: "c",
        visibility: "members",
      },
    });
    for (const f of [priv.id, draft.id, open.id]) {
      await prisma.comment.create({
        data: { feedId: f, userId: u, content: "x" },
      });
    }
    const hidden = await prisma.feed.create({
      data: {
        slug: "reported",
        title: "신고로 숨김",
        content: "c",
        visibility: "public",
        hiddenAt: new Date(),
      },
    });
    await prisma.comment.create({
      data: { feedId: hidden.id, userId: u, content: "x" },
    });
    const { items: list } = await m.getCommentsByUser(u, 20);
    expect(list.map((c) => c.feed.slug)).toEqual(["open"]); // 비공개·초안·숨김 제외
  });
});

describe("프로필 댓글 더보기", () => {
  test("쪽 단위로(skip) 가져오고 다음 쪽이 있는지 알려 준다 — 예전엔 20개에서 끝", async () => {
    const { makeUser, makeFeed } = await import("@/lib/test-factories");
    const { prisma } = await import("@/lib/prisma");
    const u = await makeUser(prisma);
    const f = await makeFeed(prisma, {
      status: "published",
      visibility: "members",
      slug: "pc-more",
    });
    for (let i = 0; i < 25; i++)
      await prisma.comment.create({
        data: {
          feedId: f.id,
          userId: u.id,
          content: `댓글 ${i}`,
          createdAt: new Date(Date.now() - i * 1000),
        },
      });
    const { getCommentsByUser } = await import("@/lib/comments");
    const first = await getCommentsByUser(u.id, 20);
    expect(first.items).toHaveLength(20);
    expect(first.hasMore).toBe(true);
    const second = await getCommentsByUser(u.id, 20, 20);
    expect(second.items.map((c) => c.content)).toEqual([
      "댓글 20",
      "댓글 21",
      "댓글 22",
      "댓글 23",
      "댓글 24",
    ]);
    expect(second.hasMore).toBe(false);
  });
});

describe("큰 스레드의 답글은 나눠서", () => {
  // 답글 n개 달린 상위 댓글(시각을 1초씩 벌려 순서 고정).
  async function threadWith(slug: string, n: number) {
    const f = await prisma.feed.create({
      data: { slug, title: slug, content: "c", visibility: "public" },
    });
    const top = await prisma.comment.create({
      data: { feedId: f.id, userId: alice, content: "상위" },
    });
    const base = Date.UTC(2030, 0, 1);
    await prisma.comment.createMany({
      data: Array.from({ length: n }, (_, i) => ({
        feedId: f.id,
        userId: bob,
        parentId: top.id,
        content: `답글${i}`,
        createdAt: new Date(base + i * 1000),
      })),
    });
    return { feedId: f.id, topId: top.id };
  }

  test("처음엔 오래된 순으로 REPLY_PAGE_SIZE개 + 전체 수·이어 받을 커서, 커서로 나머지", async () => {
    const n = m.REPLY_PAGE_SIZE + 7;
    const t = await threadWith("big-thread", n);
    const { items } = await m.getFeedComments(t.feedId);
    const top = items[0];
    expect(top.replies).toHaveLength(m.REPLY_PAGE_SIZE);
    expect(top.replies[0].content).toBe("답글0");
    expect(top.replyCount).toBe(n);
    expect(top.replyCursor).toBeTruthy();
    const more = await m.getMoreReplies(t.feedId, t.topId, top.replyCursor!);
    expect(more.nodes.map((r) => r.content)).toEqual(
      Array.from({ length: 7 }, (_, i) => `답글${m.REPLY_PAGE_SIZE + i}`),
    );
    expect(more.cursor).toBeNull(); // 다 받음
    // 다른 글의 댓글·답글이 아닌 댓글로는 못 받음
    expect(
      (await m.getMoreReplies(feedId, t.topId, top.replyCursor!)).nodes,
    ).toEqual([]);
    expect(
      (await m.getMoreReplies(t.feedId, t.topId, "망가진커서")).nodes,
    ).toEqual([]);
  });

  test("답글이 적으면 커서 없음", async () => {
    const t = await threadWith("small-thread", 3);
    const top = (await m.getFeedComments(t.feedId)).items[0];
    expect([top.replies.length, top.replyCount, top.replyCursor]).toEqual([
      3,
      3,
      null,
    ]);
  });

  test("댓글 링크가 가리키는 답글이 앞 묶음 밖이어도 그 답글까지 불러옴", async () => {
    const n = m.REPLY_PAGE_SIZE + 20;
    const t = await threadWith("linked-big", n);
    const target = await prisma.comment.findFirstOrThrow({
      where: { parentId: t.topId, content: `답글${m.REPLY_PAGE_SIZE + 10}` },
    });
    const pinned = await m.linkedCommentThread(t.feedId, [], target.id);
    expect(pinned!.replies.some((r) => r.id === target.id)).toBe(true);
    expect(pinned!.replyCount).toBe(n);
    expect(pinned!.replyCursor).toBeTruthy(); // 그 뒤 답글은 더 보기로
  });
});

describe("답글 삭제 결과", () => {
  test("deleteComment은 부모 id를 돌려준다(상위 댓글이면 null)", async () => {
    const f = await prisma.feed.create({
      data: {
        slug: "del-parent",
        title: "D",
        content: "c",
        visibility: "public",
      },
    });
    const top = await prisma.comment.create({
      data: { feedId: f.id, userId: alice, content: "상위" },
    });
    const reply = await prisma.comment.create({
      data: { feedId: f.id, userId: bob, parentId: top.id, content: "답" },
    });
    expect(await m.deleteComment(reply.id, bob)).toEqual({
      ok: true,
      parentId: top.id,
    });
    expect(await m.deleteComment(top.id, alice)).toEqual({
      ok: true,
      parentId: null,
    });
  });
});
