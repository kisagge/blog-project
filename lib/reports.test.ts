import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeUser, makeFeed, makeComment } from "@/lib/test-factories";

type M = typeof import("@/lib/reports");
type Db = (typeof import("@/lib/prisma"))["prisma"];
let m: M;
let prisma: Db;
let cleanup: () => Promise<void>;

let author: string; // 콘텐츠 작성자(회원)
let reporter: string; // 신고자(회원)
let other: string; // 또 다른 신고자
let commentId: string; // author의 댓글
let memberFeedId: string; // author의 회원 글
let adminFeedId: string; // 관리자 글(authorId null)

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma as Db;
  cleanup = db.cleanup;
  m = await import("@/lib/reports");

  author = (await makeUser(prisma)).id;
  reporter = (await makeUser(prisma)).id;
  other = (await makeUser(prisma)).id;
  const feed = await makeFeed(prisma, { slug: "host", title: "호스트글" });
  commentId = (
    await makeComment(prisma, feed.id, author, { content: "내 댓글" })
  ).id;
  memberFeedId = (
    await makeFeed(prisma, {
      slug: "member-post",
      title: "회원 글",
      visibility: "members",
      status: "published",
      authorId: author,
    })
  ).id;
  adminFeedId = (await makeFeed(prisma, { slug: "admin-post" })).id; // authorId null
});
afterAll(async () => {
  await cleanup();
});

describe("createReport", () => {
  test("타인 댓글 신고 적재(created=true), 중복은 created=false", async () => {
    const r1 = await m.createReport({
      reporterId: reporter,
      targetType: "comment",
      targetId: commentId,
      reason: "spam",
    });
    expect(r1).toEqual({ ok: true, created: true, firstForTarget: true });
    const r2 = await m.createReport({
      reporterId: reporter,
      targetType: "comment",
      targetId: commentId,
      reason: "abuse", // 사유 달라도 같은 (대상,신고자)면 무시
    });
    expect(r2).toEqual({ ok: true, created: false, firstForTarget: false });
    expect(
      await prisma.report.count({
        where: { targetType: "comment", targetId: commentId },
      }),
    ).toBe(1);
  });

  test("본인 콘텐츠 신고는 거부", async () => {
    const r = await m.createReport({
      reporterId: author,
      targetType: "comment",
      targetId: commentId,
      reason: "spam",
    });
    expect(r).toEqual({
      ok: false,
      error: "본인 콘텐츠는 신고할 수 없습니다.",
    });
  });

  test("없는 대상은 거부", async () => {
    const r = await m.createReport({
      reporterId: reporter,
      targetType: "comment",
      targetId: "nope",
      reason: "spam",
    });
    expect(r.ok).toBe(false);
  });

  test("관리자 글(authorId null)은 신고 대상 아님", async () => {
    const r = await m.createReport({
      reporterId: reporter,
      targetType: "feed",
      targetId: adminFeedId,
      reason: "spam",
    });
    expect(r.ok).toBe(false);
  });

  test("관리자 댓글은 신고 대상 아님", async () => {
    const admin = await makeUser(prisma, {
      email: "adm@test.local",
      nickname: "관리",
      role: "admin",
    });
    const feed = await makeFeed(prisma, { slug: "ac-feed" });
    const ac = await makeComment(prisma, feed.id, admin.id, {
      content: "관리자 댓글",
    });
    const r = await m.createReport({
      reporterId: reporter,
      targetType: "comment",
      targetId: ac.id,
      reason: "spam",
    });
    expect(r).toEqual({ ok: false, error: "신고할 수 없는 콘텐츠입니다." });
  });

  test("회원 글 신고는 적재", async () => {
    const r = await m.createReport({
      reporterId: reporter,
      targetType: "feed",
      targetId: memberFeedId,
      reason: "etc",
      detail: "  설명  ",
    });
    expect(r).toEqual({ ok: true, created: true, firstForTarget: true });
    const row = await prisma.report.findFirst({
      where: { targetType: "feed", targetId: memberFeedId },
    });
    expect(row?.detail).toBe("설명"); // trim
  });

  test("두 번째 신고자는 firstForTarget=false(별도 행)", async () => {
    const r = await m.createReport({
      reporterId: other,
      targetType: "feed",
      targetId: memberFeedId,
      reason: "spam",
    });
    expect(r).toEqual({ ok: true, created: true, firstForTarget: false });
    expect(
      await prisma.report.count({
        where: { targetType: "feed", targetId: memberFeedId },
      }),
    ).toBe(2);
  });
});

describe("queue · 모더레이션 전이", () => {
  test("listReportQueue: 대상별 그룹·신고 수·사유 집계", async () => {
    // 댓글: reporter(spam) + other(abuse) → 2건/2사유
    await m.createReport({
      reporterId: other,
      targetType: "comment",
      targetId: commentId,
      reason: "abuse",
    });
    const queue = await m.listReportQueue();
    const c = queue.find((q) => q.targetId === commentId);
    expect(c?.targetType).toBe("comment");
    expect(c?.reportCount).toBe(2);
    expect(new Set(c?.reasons)).toEqual(new Set(["spam", "abuse"]));
    expect(c?.preview).toBe("내 댓글");
    expect(c?.slug).toBe("host");
    expect(c?.hidden).toBe(false);
    // 신고 많은 순 정렬: 댓글(2) 먼저
    expect(queue[0]?.targetId).toBe(commentId);
  });

  test("hideTarget: hiddenAt 설정 + pending → resolved", async () => {
    await m.hideTarget("comment", commentId);
    const c = await prisma.comment.findUnique({ where: { id: commentId } });
    expect(c?.hiddenAt).not.toBeNull();
    expect(
      await prisma.report.count({
        where: {
          targetType: "comment",
          targetId: commentId,
          status: "pending",
        },
      }),
    ).toBe(0);
    expect(
      await prisma.report.count({
        where: {
          targetType: "comment",
          targetId: commentId,
          status: "resolved",
        },
      }),
    ).toBe(2);
    // 숨김된 대상은 큐에서 빠짐
    expect(
      (await m.listReportQueue()).some((q) => q.targetId === commentId),
    ).toBe(false);
  });

  test("이미 숨김된 대상은 신고 거부", async () => {
    const r = await m.createReport({
      reporterId: other,
      targetType: "comment",
      targetId: commentId,
      reason: "spam",
    });
    expect(r).toEqual({ ok: false, error: "이미 가려진 콘텐츠입니다." });
  });

  test("unhideTarget: hiddenAt 해제(되돌리기)", async () => {
    await m.unhideTarget("comment", commentId);
    const c = await prisma.comment.findUnique({ where: { id: commentId } });
    expect(c?.hiddenAt).toBeNull();
  });

  test("dismissReports: pending → dismissed(숨김 없음)", async () => {
    await m.dismissReports("feed", memberFeedId);
    const f = await prisma.feed.findUnique({ where: { id: memberFeedId } });
    expect(f?.hiddenAt).toBeNull();
    expect(
      await prisma.report.count({
        where: {
          targetType: "feed",
          targetId: memberFeedId,
          status: "dismissed",
        },
      }),
    ).toBe(2); // reporter + other 두 신고 모두 기각
  });

  test("countPendingReportTargets: pending 걸린 고유 대상 수", async () => {
    // 위에서 comment는 resolved, feed는 dismissed → pending 0
    expect(await m.countPendingReportTargets()).toBe(0);
  });

  test("countHiddenTargets: 숨김 댓글 + 회원 글 합", async () => {
    const before = await m.countHiddenTargets();
    const u = (await makeUser(prisma)).id;
    const feed = await makeFeed(prisma, { slug: "ht", title: "HT" });
    const c = await makeComment(prisma, feed.id, u);
    await prisma.comment.update({
      where: { id: c.id },
      data: { hiddenAt: new Date() },
    });
    await makeFeed(prisma, {
      slug: "ht-feed",
      authorId: u,
      hiddenAt: new Date(),
    });
    expect(await m.countHiddenTargets()).toBe(before + 2);
  });
});

describe("hideTarget/unhideTarget — 대상 정보 반환(작성자 알림·화면 갱신용, DB 값)", () => {
  test("회원 댓글: 작성자 id·글 slug", async () => {
    const info = await m.hideTarget("comment", commentId);
    expect(info).toMatchObject({ targetType: "comment", authorId: author });
    expect(typeof info?.slug).toBe("string");
    expect(await m.unhideTarget("comment", commentId)).toMatchObject({
      authorId: author,
    });
  });

  test("없는 대상은 null(쓰기 없음)", async () => {
    expect(await m.hideTarget("feed", "no-such-id")).toBeNull();
    expect(await m.unhideTarget("comment", "no-such-id")).toBeNull();
  });
});

describe("처리한 신고의 신고자(결과 알림 대상)", () => {
  test("숨김·기각은 이번에 처리한(대기→처리) 신고의 신고자만 돌려준다 — 다시 눌러도 빈 목록", async () => {
    const owner = (await makeUser(prisma)).id;
    const r1 = (await makeUser(prisma)).id;
    const r2 = (await makeUser(prisma)).id;
    const feed = await makeFeed(prisma, { slug: "rr-host", title: "RR" });
    const c = await prisma.comment.create({
      data: { feedId: feed.id, userId: owner, content: "신고될 댓글" },
    });
    for (const reporterId of [r1, r2])
      await m.createReport({
        reporterId,
        targetType: "comment",
        targetId: c.id,
        reason: "spam",
      });
    const hidden = await m.hideTarget("comment", c.id);
    expect(new Set(hidden?.reporterIds)).toEqual(new Set([r1, r2]));
    expect((await m.hideTarget("comment", c.id))?.reporterIds).toEqual([]);

    const f2 = await makeFeed(prisma, {
      slug: "rr-feed",
      title: "RR2",
      authorId: owner,
      status: "published",
    });
    await m.createReport({
      reporterId: r1,
      targetType: "feed",
      targetId: f2.id,
      reason: "etc",
    });
    expect(await m.dismissReports("feed", f2.id)).toEqual([r1]);
    expect(await m.dismissReports("feed", f2.id)).toEqual([]);
  });
});

describe("프로필 신고(닉네임·소개·사진)", () => {
  test("승인 회원 프로필만 신고 가능 — 본인·관리자 계정·탈퇴 회원은 거부, 신고 당시 프로필을 남김", async () => {
    const target = await makeUser(prisma, {
      nickname: "나쁜닉",
      bio: "광고 소개",
    });
    const r1 = (await makeUser(prisma)).id;
    expect(
      await m.createReport({
        reporterId: r1,
        targetType: "user",
        targetId: target.id,
        reason: "abuse",
      }),
    ).toMatchObject({ ok: true, created: true, firstForTarget: true });
    const row = await prisma.report.findFirstOrThrow({
      where: { targetType: "user", targetId: target.id },
    });
    expect(row.snapshot).toContain("나쁜닉");
    expect(row.snapshot).toContain("광고 소개");
    expect(
      await m.createReport({
        reporterId: target.id,
        targetType: "user",
        targetId: target.id,
        reason: "spam",
      }),
    ).toEqual({ ok: false, error: "본인 프로필은 신고할 수 없습니다." });
    const gone = await makeUser(prisma, {
      status: "withdrawn",
      role: "withdrawn",
    });
    expect(
      (
        await m.createReport({
          reporterId: r1,
          targetType: "user",
          targetId: gone.id,
          reason: "spam",
        })
      ).ok,
    ).toBe(false);
  });

  test("신고 큐에 프로필 항목(닉네임·소개), 신고 뒤 바꾸면 '신고 후 수정됨'", async () => {
    const target = await makeUser(prisma, {
      nickname: "큐프로필",
      bio: "소개글",
    });
    const r1 = (await makeUser(prisma)).id;
    await m.createReport({
      reporterId: r1,
      targetType: "user",
      targetId: target.id,
      reason: "spam",
    });
    let item = (await m.listReportQueue()).find(
      (q) => q.targetId === target.id,
    );
    expect(item).toMatchObject({
      targetType: "user",
      preview: "큐프로필",
      authorId: target.id,
      editedSinceReport: false,
    });
    await prisma.user.update({
      where: { id: target.id },
      data: { bio: "몰래 바꾼 소개" },
    });
    item = (await m.listReportQueue()).find((q) => q.targetId === target.id);
    expect(item?.editedSinceReport).toBe(true);
    expect(item?.reportedText).toContain("소개글");
  });

  test("프로필 초기화: 사진·소개 지우고 임시 닉네임, 대기 신고는 처리, 이번에 처리한 신고자 반환", async () => {
    const target = await makeUser(prisma, {
      nickname: "초기화될닉",
      bio: "나쁜 소개",
      avatarUrl: "/uploads/00000000-0000-4000-8000-00000000abcd.png",
    });
    const r1 = (await makeUser(prisma)).id;
    await m.createReport({
      reporterId: r1,
      targetType: "user",
      targetId: target.id,
      reason: "abuse",
    });
    const res = await m.resetReportedProfile(target.id);
    expect(res).toMatchObject({
      reporterIds: [r1],
      oldAvatarUrl: target.avatarUrl,
    });
    const u = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    expect(u.avatarUrl).toBeNull();
    expect(u.bio).toBeNull();
    expect(u.nickname).toMatch(/^회원[0-9a-f]{8}$/);
    expect(u.nicknameKey).toBe(u.nickname.toLowerCase());
    expect(
      await prisma.report.count({
        where: { targetType: "user", targetId: target.id, status: "pending" },
      }),
    ).toBe(0);
    expect((await m.resetReportedProfile(target.id))?.reporterIds).toEqual([]); // 다시 눌러도 중복 없음
    expect(await m.resetReportedProfile("없는id")).toBeNull();
  });

  test("탈퇴한 회원의 프로필 신고는 처리할 수 없는 대상 — 배지에서 빠지고 정리 작업이 닫음", async () => {
    const target = await makeUser(prisma);
    const r1 = (await makeUser(prisma)).id;
    await m.createReport({
      reporterId: r1,
      targetType: "user",
      targetId: target.id,
      reason: "spam",
    });
    const before = await m.countPendingReportTargets();
    await prisma.user.update({
      where: { id: target.id },
      data: { status: "withdrawn", role: "withdrawn" },
    });
    expect(await m.countPendingReportTargets()).toBe(before - 1);
    await m.closeOrphanReports();
    expect(
      await prisma.report.count({
        where: { targetType: "user", targetId: target.id, status: "pending" },
      }),
    ).toBe(0);
  });
});

describe("프로필 초기화 — 임시 닉네임 선점", () => {
  test("'회원'+16진수 8자 형식은 회원이 쓸 수 없는 예약 닉네임", async () => {
    const { isNicknameTaken } = await import("@/lib/users");
    expect(await isNicknameTaken("회원abcd1234")).toBe(true);
    expect(await isNicknameTaken("회원ABCD1234")).toBe(true);
    expect(await isNicknameTaken("회원님")).toBe(false);
  });

  test("누가 이미 그 이름을 쓰고 있어도(예약 전 가입 등) 초기화는 더 긴 이름으로 성공", async () => {
    const target = await makeUser(prisma, { nickname: "선점당할닉" });
    const short = `회원${target.id.replace(/-/g, "").slice(0, 8)}`;
    await makeUser(prisma, { nickname: short });
    const res = await m.resetReportedProfile(target.id);
    expect(res).not.toBeNull();
    const u = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    expect(u.nickname).not.toBe(short);
    expect(u.nickname).toMatch(/^회원[0-9a-f]{12,}$/);
  });
});

describe("프로필 초기화 — 마지막 후보는 반드시 다른 이름", () => {
  test("id가 짧아 앞 8자와 전체가 같고 그 이름이 이미 쓰여도 무작위 이름으로 성공", async () => {
    const target = await prisma.user.create({
      data: {
        id: "short-id",
        email: "short@x.com",
        nickname: "짧은id닉",
        passwordHash: "-",
        status: "approved",
      },
    });
    await makeUser(prisma, { nickname: "회원shortid" });
    expect(await m.resetReportedProfile(target.id)).not.toBeNull();
    const u = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    expect(u.nickname).toMatch(/^회원[0-9a-f]{32}$/);
  });
});

describe("신고 상세 설명을 관리자에게", () => {
  test("큐 항목에 신고자가 적은 설명(빈 것 제외, 최근 3개까지)", async () => {
    const owner = (await makeUser(prisma)).id;
    const feed = await makeFeed(prisma, { slug: "detail-host", title: "D" });
    const c = await prisma.comment.create({
      data: { feedId: feed.id, userId: owner, content: "문제 댓글" },
    });
    const rs = await Promise.all([1, 2, 3, 4, 5].map(() => makeUser(prisma)));
    const details = [
      "따라다니며 욕설",
      "",
      "같은 내용 반복",
      "광고 링크",
      "다른 글에서도 이럼",
    ];
    for (const [i, r] of rs.entries())
      await m.createReport({
        reporterId: r.id,
        targetType: "comment",
        targetId: c.id,
        reason: "abuse",
        detail: details[i],
      });
    const item = (await m.listReportQueue()).find((q) => q.targetId === c.id);
    expect(item?.details).toHaveLength(3);
    expect(item?.details).not.toContain("");
    expect(item?.details).toContain("다른 글에서도 이럼");
  });
});
