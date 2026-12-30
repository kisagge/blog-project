// 체중 기록(관리자 개인용 — 식단 화면) — 하루 하나, 기간 목록, 추이 요약, 입력 검사.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";

let cleanup: () => Promise<void>;
let w: typeof import("@/lib/weights");

beforeAll(async () => {
  const db = await setupTestDb();
  cleanup = db.cleanup;
  w = await import("@/lib/weights");
});
afterAll(async () => {
  await cleanup();
});

describe("체중 기록", () => {
  test("하루 하나 — 다시 저장하면 바꾸고, 지우면 없음", async () => {
    expect(await w.getWeight("2026-12-01")).toBeNull();
    await w.setWeight("2026-12-01", 72.4);
    await w.setWeight("2026-12-01", 72.1);
    expect(await w.getWeight("2026-12-01")).toBe(72.1);
    expect(await w.deleteWeight("2026-12-01")).toBe(true);
    expect(await w.getWeight("2026-12-01")).toBeNull();
    expect(await w.deleteWeight("2026-12-01")).toBe(false);
  });

  test("기간 목록은 날짜 순(양 끝 포함)", async () => {
    await w.setWeight("2026-11-12", 73);
    await w.setWeight("2026-11-10", 73.5);
    await w.setWeight("2026-11-20", 72.8);
    await w.setWeight("2026-11-30", 99); // 범위 밖
    expect(await w.getWeightsBetween("2026-11-10", "2026-11-20")).toEqual([
      { date: "2026-11-10", kg: 73.5 },
      { date: "2026-11-12", kg: 73 },
      { date: "2026-11-20", kg: 72.8 },
    ]);
  });

  test("추이 요약: 최근 값, 첫 기록 대비 변화(소수 한 자리), 최저·최고 — 없으면 null", () => {
    expect(
      w.weightSummary([
        { date: "2026-11-10", kg: 73.5 },
        { date: "2026-11-12", kg: 73.9 },
        { date: "2026-11-20", kg: 72.3 },
      ]),
    ).toEqual({
      latest: { date: "2026-11-20", kg: 72.3 },
      change: -1.2,
      min: 72.3,
      max: 73.9,
    });
    expect(w.weightSummary([])).toBeNull();
  });

  test("입력 검사: 20~300kg, 소수 한 자리로, 빈 칸·문자는 오류", () => {
    expect(
      w.WeightInputSchema.safeParse({ date: "2026-12-28", kg: "72.46" }).data,
    ).toEqual({ date: "2026-12-28", kg: 72.5 });
    for (const kg of ["", "abc", "19.9", "300.1"])
      expect(
        w.WeightInputSchema.safeParse({ date: "2026-12-28", kg }).success,
      ).toBe(false);
    expect(
      w.WeightInputSchema.safeParse({ date: "2026-13-01", kg: "70" }).success,
    ).toBe(false);
  });
});

describe("추이 분석", () => {
  test("7일 이동평균: 그날까지 최근 7일 안에 잰 값들의 평균(안 잰 날은 건너뜀), 소수 한 자리", () => {
    const pts = [
      { date: "2026-12-01", kg: 74 },
      { date: "2026-12-03", kg: 73 },
      { date: "2026-12-07", kg: 72 }, // 12/01~12/07: 74·73·72 → 73
      { date: "2026-12-08", kg: 72.5 }, // 12/02~12/08: 73·72·72.5 → 72.5
      { date: "2026-12-20", kg: 71 }, // 12/14~12/20: 71
    ];
    expect(w.movingAverage(pts)).toEqual([
      { date: "2026-12-01", kg: 74 },
      { date: "2026-12-03", kg: 73.5 },
      { date: "2026-12-07", kg: 73 },
      { date: "2026-12-08", kg: 72.5 },
      { date: "2026-12-20", kg: 71 },
    ]);
  });

  test("그날 또는 그 전 가장 최근 체중", async () => {
    await w.setWeight("2026-10-05", 75);
    await w.setWeight("2026-10-09", 74.5);
    expect(await w.latestWeightOnOrBefore("2026-10-09")).toEqual({
      date: "2026-10-09",
      kg: 74.5,
    });
    expect(await w.latestWeightOnOrBefore("2026-10-08")).toEqual({
      date: "2026-10-05",
      kg: 75,
    });
    expect(await w.latestWeightOnOrBefore("2026-10-01")).toBeNull();
  });

  test("체중 1kg당 단백질(소수 한 자리)", () => {
    expect(w.proteinPerKg(140, 72.4)).toBe(1.9);
    expect(w.proteinPerKg(0, 70)).toBe(0);
  });
});
