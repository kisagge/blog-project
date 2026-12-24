import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";

type Prisma = (typeof import("@/lib/prisma"))["prisma"];
let prisma: Prisma;
let cleanup: () => Promise<void>;
let h: typeof import("@/lib/health");

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma as Prisma;
  cleanup = db.cleanup;
  h = await import("@/lib/health");
});
afterAll(async () => {
  await cleanup();
});

describe("디스크 판정", () => {
  test("남은 용량 우선: 1GB 미만·2% 미만이면 full, 3GB 미만·10% 미만이면 low", () => {
    expect(h.classifyDisk({ freePct: 40, freeMb: 16_000 })).toBe("ok"); // 40GB 서버에 16GB 남음
    expect(h.classifyDisk({ freePct: 3, freeMb: 13_000 })).toBe("low"); // 큰 디스크 — 비율만 낮음(예전 기준이면 full)
    expect(h.classifyDisk({ freePct: 6, freeMb: 2_400 })).toBe("low");
    expect(h.classifyDisk({ freePct: 2.5, freeMb: 1_000 })).toBe("full"); // 40GB 서버에 1GB 미만
    expect(h.classifyDisk({ freePct: 1, freeMb: 40_000 })).toBe("full");
  });

  test("실제 디스크도 읽힌다(값 범위)", async () => {
    const d = await h.diskStatus(process.cwd());
    expect(d.freePct).toBeGreaterThan(0);
    expect(d.freePct).toBeLessThanOrEqual(100);
    expect(["ok", "low", "full"]).toContain(d.level);
  });
});

describe("쓰기 확인", () => {
  test("실제로 한 행을 쓰고, 1분 안에 다시 부르면 쓰지 않고 지난 결과", async () => {
    const t0 = Date.now();
    expect(await h.writeProbe(t0)).toBe(true);
    const row = await prisma.jobStatus.findUniqueOrThrow({
      where: { name: "health-probe" },
    });
    expect(row.lastSuccessAt.getTime()).toBe(t0);
    expect(await h.writeProbe(t0 + 30_000)).toBe(true);
    expect(
      (
        await prisma.jobStatus.findUniqueOrThrow({
          where: { name: "health-probe" },
        })
      ).lastSuccessAt.getTime(),
    ).toBe(t0);
    expect(await h.writeProbe(t0 + 61_000)).toBe(true);
    expect(
      (
        await prisma.jobStatus.findUniqueOrThrow({
          where: { name: "health-probe" },
        })
      ).lastSuccessAt.getTime(),
    ).toBe(t0 + 61_000);
  });
});
