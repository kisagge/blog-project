// 하루 주기 작업의 마지막 성공 시각은 DB에 남긴다 — 메모리에만 두면 배포·재시작이 48시간보다 잦을 때 매번
// 초기화돼, 보존 정리가 계속 실패해도 stale(장애 이슈)이 뜨지 않았다.
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import { setupTestDb } from "@/lib/test-db";

type Prisma = (typeof import("@/lib/prisma"))["prisma"];
let prisma: Prisma;
let cleanup: () => Promise<void>;
let bg: typeof import("@/lib/background-task");
const DAY = 24 * 60 * 60_000;

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma as Prisma;
  cleanup = db.cleanup;
  bg = await import("@/lib/background-task");
});
afterAll(async () => {
  await cleanup();
});
afterEach(() => {
  bg.stopBackgroundTask("t-daily");
  bg.stopBackgroundTask("t-daily-ok");
});

describe("하루 주기 작업 상태 — 재시작해도 이어짐", () => {
  test("지난 프로세스부터 계속 실패해 마지막 성공이 오래됐으면, 막 시작했어도 stale", async () => {
    await prisma.jobStatus.create({
      data: { name: "t-daily", lastSuccessAt: new Date(Date.now() - 3 * DAY) },
    });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    bg.startBackgroundTask(
      "t-daily",
      async () => {
        throw new Error("계속 실패");
      },
      { firstDelayMs: 10 * 60_000, intervalMs: DAY },
    );
    expect(await bg.staleBackgroundTasks()).toContain("t-daily");
    err.mockRestore();
  });

  test("성공하면 DB에 마지막 성공 시각을 남긴다", async () => {
    bg.startBackgroundTask("t-daily-ok", async () => {}, {
      firstDelayMs: 0,
      intervalMs: DAY,
    });
    await vi.waitFor(async () =>
      expect(
        await prisma.jobStatus.findUnique({ where: { name: "t-daily-ok" } }),
      ).not.toBeNull(),
    );
    expect(await bg.staleBackgroundTasks()).not.toContain("t-daily-ok");
  });
});

describe("건너뛴 실행은 성공으로 기록하지 않음", () => {
  test("작업이 TASK_SKIPPED를 돌려주면 마지막 성공 시각을 바꾸지 않는다(건너뛰기가 기록을 계속 밀어 영영 안 도는 일 없게)", async () => {
    const old = new Date(Date.now() - 2 * 60 * 60_000);
    await prisma.jobStatus.create({
      data: { name: "t-skip", lastSuccessAt: old },
    });
    bg.startBackgroundTask("t-skip", async () => bg.TASK_SKIPPED, {
      firstDelayMs: 0,
      intervalMs: DAY,
    });
    await new Promise((r) => setTimeout(r, 50));
    bg.stopBackgroundTask("t-skip");
    const row = await prisma.jobStatus.findUniqueOrThrow({
      where: { name: "t-skip" },
    });
    expect(row.lastSuccessAt.getTime()).toBe(old.getTime());
  });
});
