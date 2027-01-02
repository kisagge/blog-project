import { vi } from "vitest";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeUser } from "@/lib/test-factories";

type Mod = typeof import("@/lib/retention");
let m: Mod;
let prisma: Awaited<ReturnType<typeof setupTestDb>>["prisma"];
let cleanup: () => Promise<void>;

const NOW = new Date("2026-11-20T00:00:00.000Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
const kstDayOf = (d: Date) =>
  new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma;
  cleanup = db.cleanup;
  const u = await makeUser(prisma);

  // View: 200일 전(삭제) / 20일 전(유지)
  for (const [id, d] of [
    ["v-old", 200],
    ["v-new", 20],
  ] as const)
    await prisma.view.create({
      data: {
        id,
        entityType: "feed",
        entityId: "f1",
        visitorId: id,
        day: kstDayOf(daysAgo(d)),
        createdAt: daysAgo(d),
      },
    });
  // 알림: 읽은 100일 전(삭제) / 읽은 30일 전(유지) / 안 읽은 100일 전(유지) / 안 읽은 400일 전(삭제)
  const notes: [string, number, boolean][] = [
    ["n-read-old", 100, true],
    ["n-read-new", 30, true],
    ["n-unread-100", 100, false],
    ["n-unread-400", 400, false],
  ];
  for (const [id, d, read] of notes)
    await prisma.notification.create({
      data: {
        id,
        userId: u.id,
        body: id,
        createdAt: daysAgo(d),
        readAt: read ? daysAgo(d) : null,
      },
    });
  // 감사 로그: 400일 전(삭제) / 300일 전(유지)
  for (const [id, d] of [
    ["a-old", 400],
    ["a-new", 300],
  ] as const)
    await prisma.auditLog.create({
      data: {
        id,
        action: "x",
        targetType: "site",
        summary: id,
        createdAt: daysAgo(d),
      },
    });
  // 재설정 코드: 2일 전(삭제) / 방금(유지 — 쿨다운·검증 유예에 필요)
  for (const [id, ms] of [
    ["r-old", 2 * 86_400_000],
    ["r-new", 60_000],
  ] as const)
    await prisma.passwordResetCode.create({
      data: {
        id,
        email: "x@x.com",
        codeHash: "-",
        createdAt: new Date(NOW.getTime() - ms),
        expiresAt: new Date(NOW.getTime() - ms + 180_000),
      },
    });
  // 가입 인증: 하루 지난 미인증 신청(삭제 — 이메일을 다시 쓸 수 있게) / 방금 미인증(유지) / 하루 지난 인증 신청(유지)
  for (const [id, d, verified] of [
    ["s-unv-old", 2, false],
    ["s-unv-new", 0, false],
    ["s-ver-old", 2, true],
  ] as const)
    await prisma.user.create({
      data: {
        id,
        email: `${id}@x.com`,
        nickname: id,
        passwordHash: "-",
        status: "pending",
        createdAt: daysAgo(d),
        updatedAt: daysAgo(d),
        emailVerifiedAt: verified ? daysAgo(d) : null,
      },
    });
  // 가입 인증 코드: 2일 전(삭제) / 방금(유지)
  for (const [id, ms] of [
    ["e-old", 2 * 86_400_000],
    ["e-new", 60_000],
  ] as const)
    await prisma.emailVerificationCode.create({
      data: {
        id,
        email: "y@x.com",
        codeHash: "-",
        createdAt: new Date(NOW.getTime() - ms),
        expiresAt: new Date(NOW.getTime() - ms + 600_000),
      },
    });
  // 하루 게시 횟수: NOW(KST 11-20) 기준 5일 전(삭제) / 오늘(유지)
  await prisma.publishQuota.createMany({
    data: [
      { userId: "q", day: kstDayOf(daysAgo(5)), count: 5 },
      { userId: "q", day: kstDayOf(NOW), count: 2 },
    ],
  });
  m = await import("@/lib/retention");
});
afterAll(async () => {
  await cleanup();
});

const ids = async () => ({
  views: (await prisma.view.findMany()).map((r) => r.id).sort(),
  notes: (await prisma.notification.findMany()).map((r) => r.id).sort(),
  audits: (await prisma.auditLog.findMany()).map((r) => r.id).sort(),
  codes: (await prisma.passwordResetCode.findMany()).map((r) => r.id).sort(),
});

describe("pruneOldRecords", () => {
  test("보존 기간이 지난 행만 삭제하고 건수를 돌려줌", async () => {
    const res = await m.pruneOldRecords(NOW);
    expect(res).toEqual({
      views: 1,
      notifications: 2,
      auditLogs: 1,
      resetCodes: 1,
      unverifiedSignups: 1,
      signupCodes: 1,
      publishQuotas: 1,
      referrers: 0,
    });
    expect((await prisma.publishQuota.findMany()).map((q) => q.day)).toEqual([
      kstDayOf(NOW),
    ]);
    expect(
      (await prisma.user.findMany({ where: { id: { startsWith: "s-" } } }))
        .map((u) => u.id)
        .sort(),
    ).toEqual(["s-unv-new", "s-ver-old"]);
    expect(
      (await prisma.emailVerificationCode.findMany()).map((r) => r.id),
    ).toEqual(["e-new"]);
    expect(await ids()).toEqual({
      views: ["v-new"],
      notes: ["n-read-new", "n-unread-100"],
      audits: ["a-new"],
      codes: ["r-new"],
    });
  });

  test("다시 돌려도 지울 것이 없으면 0(멱등)", async () => {
    expect(await m.pruneOldRecords(NOW)).toEqual({
      views: 0,
      notifications: 0,
      auditLogs: 0,
      resetCodes: 0,
      unverifiedSignups: 0,
      signupCodes: 0,
      publishQuotas: 0,
      referrers: 0,
    });
  });
});

describe("유입 경로 보존", () => {
  test("90일 지난 출처 집계는 지움", async () => {
    await prisma.referrerDaily.createMany({
      data: [
        {
          day: kstDayOf(new Date(NOW.getTime() - 91 * 86_400_000)),
          host: "old.example",
          visits: 3,
        },
        {
          day: kstDayOf(new Date(NOW.getTime() - 89 * 86_400_000)),
          host: "new.example",
          visits: 2,
        },
      ],
    });
    expect((await m.pruneOldRecords(NOW)).referrers).toBe(1);
    expect((await prisma.referrerDaily.findMany()).map((x) => x.host)).toEqual([
      "new.example",
    ]);
  });
});

describe("startRetentionScheduler", () => {
  afterEach(() => {
    m.stopRetentionScheduler();
    vi.useRealTimers();
  });

  test("부팅 직후가 아니라 지연 후 첫 실행, 이후 하루마다", () => {
    vi.useFakeTimers();
    const run = vi.fn(async () => {});
    m.startRetentionScheduler(run, {
      firstDelayMs: 600_000,
      intervalMs: 86_400_000,
    });
    expect(run).not.toHaveBeenCalled(); // 기동 경합 회피
    vi.advanceTimersByTime(600_000);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(86_400_000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  test("중복 시작 방지", () => {
    vi.useFakeTimers();
    const run = vi.fn(async () => {});
    m.startRetentionScheduler(run, { firstDelayMs: 1000, intervalMs: 5000 });
    m.startRetentionScheduler(run, { firstDelayMs: 1000, intervalMs: 5000 });
    vi.advanceTimersByTime(6000);
    expect(run).toHaveBeenCalledTimes(2); // 지연 1회 + 인터벌 1회(중복 없음)
  });
});

describe("미인증 신청 정리 — 다시 신청·거절 이력·지울 수 없는 행", () => {
  test("오래전 신청이라도 방금 다시 신청했으면 지우지 않고, 거절 이력이 있으면 지우지 않고 거절로 되돌리며, 지울 수 없는 행은 건너뛴다", async () => {
    const at = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
    // 거절됐다가 방금(NOW 직전) 다시 신청 — createdAt은 옛날
    await prisma.user.create({
      data: {
        id: "re-applied",
        email: "re@x.com",
        nickname: "재신청",
        passwordHash: "-",
        status: "pending",
        createdAt: at(30),
        updatedAt: at(0.1),
        rejectionReason: "사유",
        rejectedAt: at(20),
      },
    });
    // 거절 이력이 있는데 다시 신청한 뒤 인증하지 않고 하루 넘게 지남
    await prisma.user.create({
      data: {
        id: "re-stale",
        email: "re-stale@x.com",
        nickname: "재신청방치",
        passwordHash: "-",
        status: "pending",
        createdAt: at(30),
        updatedAt: at(3),
        rejectionReason: "옛 사유",
        rejectedAt: at(20),
      },
    });
    // 지울 수 없는 행(댓글이 걸림) — 다른 정리를 막지 않아야
    const stuck = await prisma.user.create({
      data: {
        id: "stuck",
        email: "stuck@x.com",
        nickname: "걸린행",
        passwordHash: "-",
        status: "pending",
        createdAt: at(5),
        updatedAt: at(5),
      },
    });
    const f = await prisma.feed.create({
      data: { slug: "stuck-feed", title: "t", content: "c" },
    });
    await prisma.comment.create({
      data: { feedId: f.id, userId: stuck.id, content: "댓글" },
    });
    await prisma.user.create({
      data: {
        id: "plain-stale",
        email: "plain@x.com",
        nickname: "그냥방치",
        passwordHash: "-",
        status: "pending",
        createdAt: at(5),
        updatedAt: at(5),
      },
    });
    const warn = (await import("vitest")).vi
      .spyOn(console, "warn")
      .mockImplementation(() => {});
    const res = await m.pruneOldRecords(NOW);
    warn.mockRestore();
    const row = (id: string) => prisma.user.findUnique({ where: { id } });
    expect(await row("re-applied")).not.toBeNull();
    expect(await row("re-stale")).toMatchObject({
      status: "rejected",
      rejectionReason: "옛 사유",
    });
    expect(await row("stuck")).not.toBeNull();
    expect(await row("plain-stale")).toBeNull();
    expect(res.publishQuotas).toBeGreaterThanOrEqual(0); // 같은 단계의 다른 정리도 끝까지
  });
});
