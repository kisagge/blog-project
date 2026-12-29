import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeComment, makeFeed, makeUser } from "@/lib/test-factories";

type M = typeof import("@/lib/admin-members");
type Prisma = (typeof import("@/lib/prisma"))["prisma"];
let m: M;
let prisma: Prisma;
let cleanup: () => Promise<void>;
let memberId: string;
let otherId: string;

beforeAll(async () => {
  const db = await setupTestDb();
  cleanup = db.cleanup;
  prisma = db.prisma as Prisma;
  m = await import("@/lib/admin-members");

  const member = await makeUser(prisma, { nickname: "활동회원" });
  const other = await makeUser(prisma);
  memberId = member.id;
  otherId = other.id;
  const pub = await makeFeed(prisma, {
    authorId: memberId,
    title: "게시한 글",
    status: "published",
    visibility: "members",
  });
  await makeFeed(prisma, {
    authorId: memberId,
    title: "숨겨진 글",
    status: "published",
    visibility: "members",
    hiddenAt: new Date(),
  });
  await makeFeed(prisma, {
    authorId: memberId,
    title: "임시저장 글",
    status: "draft",
    visibility: "members",
  });
  const adminFeed = await makeFeed(prisma, { title: "관리자 글" });
  const c1 = await makeComment(prisma, adminFeed.id, memberId, {
    content: "첫 댓글",
  });
  await makeComment(prisma, pub.id, memberId, {
    content: "숨겨진 댓글",
    hiddenAt: new Date(),
  });
  await makeComment(prisma, pub.id, memberId, {
    content: "지운 댓글",
    deletedAt: new Date(),
  });
  await makeComment(prisma, pub.id, otherId, { content: "남의 댓글" });
  await prisma.follow.create({
    data: { followerId: otherId, followingId: memberId },
  });
  // 받은 신고: 회원의 글 1건 + 댓글 1건, 남의 댓글 신고는 제외
  await prisma.report.createMany({
    data: [
      {
        targetType: "feed",
        targetId: pub.id,
        reporterId: otherId,
        reason: "spam",
      },
      {
        targetType: "comment",
        targetId: c1.id,
        reporterId: otherId,
        reason: "abuse",
      },
    ],
  });
});
afterAll(async () => {
  await cleanup();
});

describe("getMemberDetail", () => {
  test("회원 정보 + 활동 요약(글·댓글·숨김·팔로우·받은 신고)", async () => {
    const d = await m.getMemberDetail(memberId);
    expect(d).toMatchObject({
      id: memberId,
      nickname: "활동회원",
      status: "approved",
      stats: {
        posts: 2, // 게시(숨김 포함)
        drafts: 1,
        hiddenPosts: 1,
        comments: 2, // 지운 댓글 제외
        hiddenComments: 1,
        followers: 1,
        following: 0,
        reportsReceived: 2,
      },
    });
  });

  test("없는 id·관리자 시스템 계정은 null", async () => {
    expect(await m.getMemberDetail("nope")).toBeNull();
    const admin = await prisma.user.create({
      data: {
        email: "admin@byjang.local",
        nickname: "관리자",
        passwordHash: "-",
        role: "admin",
        status: "approved",
      },
    });
    expect(await m.getMemberDetail(admin.id)).toBeNull();
  });
});

describe("listMemberPostsForAdmin / listMemberComments", () => {
  test("글: 초안·숨김 포함 최신순, 페이지 단위", async () => {
    const page = await m.listMemberPostsForAdmin(memberId, 1, 2);
    expect(page.total).toBe(3);
    expect(page.items).toHaveLength(2);
    const all = (await m.listMemberPostsForAdmin(memberId, 1)).items;
    expect(all.map((f) => f.title).sort()).toEqual(
      ["게시한 글", "숨겨진 글", "임시저장 글"].sort(),
    );
    expect(all.find((f) => f.title === "숨겨진 글")?.hiddenAt).not.toBeNull();
  });

  test("글별 댓글 수: 이 페이지 글만 세고(사이트 전체 댓글 집계 없이) 값은 같다", async () => {
    const { vi } = await import("vitest");
    const prisma = (await import("@/lib/prisma")).prisma;
    const posted = await prisma.feed.findFirstOrThrow({
      where: { authorId: memberId, title: "게시한 글" },
    });
    const expected = await prisma.comment.count({
      where: { feedId: posted.id },
    });
    const spy = vi.spyOn(prisma.comment, "groupBy");
    const all = (await m.listMemberPostsForAdmin(memberId, 1)).items;
    expect(all.find((f) => f.id === posted.id)?._count.comments).toBe(expected);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { feedId: { in: expect.arrayContaining([posted.id]) } },
      }),
    );
    spy.mockRestore();
  });

  test("댓글: 지운 것·숨긴 것 포함(표시용 상태), 달린 글 제목·주소, 남의 댓글 제외", async () => {
    const { items, total } = await m.listMemberComments(memberId, 1);
    expect(total).toBe(3);
    expect(items.map((c) => c.content).sort()).toEqual(
      ["숨겨진 댓글", "지운 댓글", "첫 댓글"].sort(),
    );
    const first = items.find((c) => c.content === "첫 댓글")!;
    expect(first.feed).toMatchObject({ title: "관리자 글" });
    expect(first.feed.slug).toBeTruthy();
    expect(
      items.find((c) => c.content === "지운 댓글")?.deletedAt,
    ).not.toBeNull();
  });
});

describe("listRecentComments(관리자 — 사이트 전체 최근 댓글)", () => {
  test("모든 회원의 댓글을 최신순으로(숨김·삭제 표시 포함), 작성자·글과 함께, 페이지 단위", async () => {
    const a = await makeUser(prisma, { nickname: "최근A" });
    const b = await makeUser(prisma, { nickname: "최근B" });
    const f = await makeFeed(prisma, {
      slug: "recent-c",
      title: "최근 댓글 글",
    });
    const t0 = Date.now() + 60_000; // 다른 테스트의 댓글보다 뒤
    const c1 = await prisma.comment.create({
      data: {
        feedId: f.id,
        userId: a.id,
        content: "첫째",
        createdAt: new Date(t0),
      },
    });
    const c2 = await prisma.comment.create({
      data: {
        feedId: f.id,
        userId: b.id,
        content: "둘째",
        createdAt: new Date(t0 + 1000),
        hiddenAt: new Date(),
      },
    });
    const { items, total, pageSize } = await m.listRecentComments(1);
    expect(items.slice(0, 2).map((c) => c.id)).toEqual([c2.id, c1.id]);
    expect(items[0]).toMatchObject({
      content: "둘째",
      user: { id: b.id, nickname: "최근B", role: "member" },
      feed: { slug: "recent-c", title: "최근 댓글 글" },
    });
    expect(items[0].hiddenAt).not.toBeNull();
    expect(total).toBeGreaterThanOrEqual(2);
    expect(pageSize).toBeGreaterThan(0);
  });
});
