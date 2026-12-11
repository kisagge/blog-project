// 신고 악용 차단: 신고 당시 내용 보관, 기각 뒤 바뀐 내용 재신고, 가려진 글 수정 차단, 지운 대상의 신고 정리.
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeComment, makeFeed, makeUser } from "@/lib/test-factories";

vi.mock("@/lib/notifications", () => ({
  notifyFollowersNewPost: vi.fn(async () => {}),
}));

type Db = (typeof import("@/lib/prisma"))["prisma"];
let r: typeof import("@/lib/reports");
let posts: typeof import("@/lib/member-posts");
let comments: typeof import("@/lib/comments");
let prisma: Db;
let cleanup: () => Promise<void>;
let author: string;
let reporter: string;
let other: string;
let hostFeedId: string;

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma as Db;
  cleanup = db.cleanup;
  r = await import("@/lib/reports");
  posts = await import("@/lib/member-posts");
  comments = await import("@/lib/comments");
  author = (await makeUser(prisma)).id;
  reporter = (await makeUser(prisma)).id;
  other = (await makeUser(prisma)).id;
  hostFeedId = (await makeFeed(prisma, { title: "호스트" })).id;
});
afterAll(async () => {
  await cleanup();
});

const report = (
  targetType: "comment" | "feed",
  targetId: string,
  by = reporter,
) => r.createReport({ reporterId: by, targetType, targetId, reason: "abuse" });
const queueItem = async (targetId: string) =>
  (await r.listReportQueue()).find((q) => q.targetId === targetId);

describe("신고 당시 내용 보관", () => {
  test("댓글: 신고 뒤 무난하게 고쳐도 관리자 큐에 신고 당시 내용과 '수정됨' 표시", async () => {
    const c = await makeComment(prisma, hostFeedId, author, {
      content: "나쁜 말",
    });
    await report("comment", c.id);
    expect(
      (await prisma.report.findFirst({ where: { targetId: c.id } }))?.snapshot,
    ).toBe("나쁜 말");
    expect((await comments.editComment(c.id, author, "착한 말")).ok).toBe(true);
    expect(await queueItem(c.id)).toMatchObject({
      preview: "착한 말",
      reportedText: "나쁜 말",
      editedSinceReport: true,
    });
  });

  test("고치지 않았으면 '수정됨' 아님", async () => {
    const c = await makeComment(prisma, hostFeedId, author, {
      content: "그대로",
    });
    await report("comment", c.id);
    expect(await queueItem(c.id)).toMatchObject({
      reportedText: "그대로",
      editedSinceReport: false,
    });
  });

  test("회원 글: 제목·본문을 함께 보관, 본문만 바꿔도 '수정됨'", async () => {
    const f = await makeFeed(prisma, {
      authorId: author,
      title: "제목",
      content: "원래 본문",
      status: "published",
      visibility: "members",
    });
    await report("feed", f.id);
    await prisma.feed.update({
      where: { id: f.id },
      data: { content: "바꾼 본문" },
    });
    const q = await queueItem(f.id);
    expect(q?.reportedText).toContain("제목");
    expect(q?.reportedText).toContain("원래 본문");
    expect(q?.editedSinceReport).toBe(true);
  });
});

describe("기각 뒤 다시 신고", () => {
  test("기각 뒤 내용이 바뀌었으면 같은 회원의 재신고로 다시 대기(관리자 알림 대상)", async () => {
    const c = await makeComment(prisma, hostFeedId, author, {
      content: "원래 욕",
    });
    await report("comment", c.id);
    await comments.editComment(c.id, author, "무난");
    await r.dismissReports("comment", c.id);
    await comments.editComment(c.id, author, "다시 욕"); // 기각되자 되돌림
    expect(await report("comment", c.id)).toEqual({
      ok: true,
      created: true,
      firstForTarget: true,
    });
    expect(await queueItem(c.id)).toMatchObject({
      preview: "다시 욕",
      reportedText: "다시 욕",
    });
    expect(await prisma.report.count({ where: { targetId: c.id } })).toBe(1); // 같은 신고를 다시 엶(중복 행 없음)
  });

  test("기각 뒤 내용이 그대로면 재신고는 무시(같은 판단 반복 방지)", async () => {
    const c = await makeComment(prisma, hostFeedId, author, {
      content: "애매한 말",
    });
    await report("comment", c.id);
    await r.dismissReports("comment", c.id);
    expect(await report("comment", c.id)).toEqual({
      ok: true,
      created: false,
      firstForTarget: false,
    });
    expect(await queueItem(c.id)).toBeUndefined();
  });
});

describe("가려진 회원 글은 작성자가 고칠 수 없음", () => {
  test("게시 수정·임시저장 모두 거부, 내 글 목록엔 가려짐 표시", async () => {
    const res = await posts.publishPost(author, {
      title: "문제 글",
      content: "본문",
    });
    if (!res.ok) throw new Error(res.error);
    const f = await prisma.feed.findUniqueOrThrow({
      where: { slug: res.value.slug },
    });
    await r.hideTarget("feed", f.id);
    const edit = await posts.publishPost(author, {
      id: f.id,
      title: "세탁",
      content: "무난",
    });
    expect(edit).toEqual({
      ok: false,
      error: expect.stringContaining("가려진"),
    });
    const draft = await posts.saveDraft(author, {
      id: f.id,
      title: "세탁",
      content: "무난",
    });
    expect(draft).toEqual({
      ok: false,
      error: expect.stringContaining("가려진"),
    });
    expect(
      (await prisma.feed.findUniqueOrThrow({ where: { id: f.id } })).title,
    ).toBe("문제 글");
    const mine = await posts.listMyPosts(author);
    expect(mine.find((p) => p.id === f.id)?.hiddenAt).not.toBeNull();
  });

  test("게시된 글을 임시저장 경로로 고치는 것 거부(수정 표시 없이 바뀌던 우회로)", async () => {
    const res = await posts.publishPost(author, {
      title: "게시 글",
      content: "본문",
    });
    if (!res.ok) throw new Error(res.error);
    const f = await prisma.feed.findUniqueOrThrow({
      where: { slug: res.value.slug },
    });
    expect(
      await posts.saveDraft(author, {
        id: f.id,
        title: "몰래",
        content: "바꿈",
      }),
    ).toMatchObject({ ok: false });
    expect(
      (await prisma.feed.findUniqueOrThrow({ where: { id: f.id } })).title,
    ).toBe("게시 글");
  });
});

describe("지운 대상의 신고 정리", () => {
  test("댓글을 지우면(답글 없으면 완전 삭제, 있으면 삭제 표시) 그 댓글의 대기 신고를 닫음", async () => {
    const solo = await makeComment(prisma, hostFeedId, author, {
      content: "혼자",
    });
    const parent = await makeComment(prisma, hostFeedId, author, {
      content: "부모",
    });
    await makeComment(prisma, hostFeedId, other, {
      content: "답",
      parentId: parent.id,
    });
    await report("comment", solo.id);
    await report("comment", parent.id);
    await comments.deleteComment(solo.id, author);
    await comments.deleteComment(parent.id, author);
    for (const id of [solo.id, parent.id])
      expect(
        await prisma.report.count({
          where: { targetId: id, status: "pending" },
        }),
      ).toBe(0);
  });

  test("회원 글을 지우면 글과 그 글의 댓글에 걸린 대기 신고를 닫음", async () => {
    const res = await posts.publishPost(author, {
      title: "지울 글",
      content: "본문",
    });
    if (!res.ok) throw new Error(res.error);
    const f = await prisma.feed.findUniqueOrThrow({
      where: { slug: res.value.slug },
    });
    const c = await makeComment(prisma, f.id, other, {
      content: "그 글의 댓글",
    });
    await report("feed", f.id);
    await report("comment", c.id, author);
    expect((await posts.deleteMyPost(author, f.id)).ok).toBe(true);
    expect(
      await prisma.report.count({
        where: { targetId: { in: [f.id, c.id] }, status: "pending" },
      }),
    ).toBe(0);
  });

  test("배지 수는 남아 있는 대상만 세고, 하루 1회 정리가 대상 없는 대기 신고를 닫음", async () => {
    const before = await r.countPendingReportTargets();
    const f = await makeFeed(prisma, {
      authorId: author,
      title: "직접 삭제",
      status: "published",
      visibility: "members",
    });
    await report("feed", f.id);
    expect(await r.countPendingReportTargets()).toBe(before + 1);
    await prisma.feed.delete({ where: { id: f.id } }); // 탈퇴 등으로 함께 지워진 경우(신고 정리 없이)
    expect(await r.countPendingReportTargets()).toBe(before);
    expect(await r.closeOrphanReports()).toBe(1);
    expect(
      await prisma.report.count({
        where: { targetId: f.id, status: "pending" },
      }),
    ).toBe(0);
  });
});
