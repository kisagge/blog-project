// 식단·체중 기록 알림(관리자 개인용 웹 푸시) — 정한 시각이 지났는데 오늘 기록이 없으면 하루 한 번.
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import { setupTestDb } from "@/lib/test-db";

vi.mock("@/lib/push", () => ({ sendToUser: vi.fn(async () => undefined) }));

type Db = (typeof import("@/lib/prisma"))["prisma"];
let prisma: Db;
let cleanup: () => Promise<void>;
let r: typeof import("@/lib/diet-reminder");
let push: typeof import("@/lib/push");

// KST 시각 → Date
const kst = (date: string, hh: number, mm = 0) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + (hh - 9) * 3600_000 + mm * 60_000);

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma as Db;
  cleanup = db.cleanup;
  r = await import("@/lib/diet-reminder");
  push = await import("@/lib/push");
});
afterAll(async () => {
  await cleanup();
});
beforeEach(() => vi.mocked(push.sendToUser).mockClear());

describe("기록 알림 설정", () => {
  test("기본은 꺼짐(체중 9시·식단 21시), 저장하면 그대로", async () => {
    expect(await r.getReminders()).toEqual({
      weight: { enabled: false, hour: 9 },
      meals: { enabled: false, hour: 21 },
    });
    await r.setReminder("weight", true, 8);
    expect((await r.getReminders()).weight).toEqual({ enabled: true, hour: 8 });
  });
});

describe("알림 보내기", () => {
  test("시각 전엔 안 보냄 → 지나면 오늘 기록이 없을 때 한 번(오늘 화면 링크), 같은 날 다시는 안 보냄, 다음 날 또", async () => {
    await r.setReminder("weight", true, 9);
    expect(await r.runDietReminders(kst("2026-11-02", 8, 59))).toBe(0);
    expect(await r.runDietReminders(kst("2026-11-02", 9, 5))).toBe(1);
    expect(push.sendToUser).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        url: "/diet/2026-11-02",
        title: expect.stringContaining("체중"),
      }),
    );
    expect(await r.runDietReminders(kst("2026-11-02", 12))).toBe(0);
    expect(await r.runDietReminders(kst("2026-11-03", 9, 1))).toBe(1);
  });

  test("오늘 이미 적었으면 안 보냄(체중·식단 각각)", async () => {
    await r.setReminder("weight", true, 9);
    await r.setReminder("meals", true, 21);
    await prisma.weightEntry.create({ data: { date: "2026-11-10", kg: 72 } });
    await prisma.mealEntry.create({
      data: {
        date: "2026-11-10",
        meal: "lunch",
        name: "점심",
        kcal: 600,
        proteinG: 30,
      },
    });
    expect(await r.runDietReminders(kst("2026-11-10", 22))).toBe(0);
    expect(push.sendToUser).not.toHaveBeenCalled();
  });

  test("꺼진 알림은 안 보냄, 동시에 두 번 돌아도 한 번만", async () => {
    await r.setReminder("weight", false, 9);
    await r.setReminder("meals", true, 21);
    const [a, b] = await Promise.all([
      r.runDietReminders(kst("2026-11-20", 21, 30)),
      r.runDietReminders(kst("2026-11-20", 21, 30)),
    ]);
    expect(a + b).toBe(1);
    expect(push.sendToUser).toHaveBeenCalledTimes(1);
    expect(vi.mocked(push.sendToUser).mock.calls[0][1].title).toContain("식단");
  });
});
