// 운동 기록(관리자 개인용 — 식단 화면에서 함께): 세트마다 종목·무게·횟수, 하루 보기, 달력 표시, 종목별 최고 기록.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";

let cleanup: () => Promise<void>;
let w: typeof import("@/lib/workouts");

beforeAll(async () => {
  const db = await setupTestDb();
  cleanup = db.cleanup;
  w = await import("@/lib/workouts");
});
afterAll(async () => {
  await cleanup();
});

const set = (date: string, exercise: string, weightKg: number, reps: number) =>
  w.addSet({ date, exercise, weightKg, reps });

describe("세트 기록·하루 보기", () => {
  test("종목은 처음 한 순서로, 세트는 넣은 순서로 — 종목별·하루 볼륨(무게×횟수 합)", async () => {
    await set("2026-12-01", "스쿼트", 100, 5);
    await set("2026-12-01", "벤치프레스", 60, 10);
    await set("2026-12-01", "스쿼트", 100, 5);
    await set("2026-12-01", "턱걸이", 0, 8); // 맨몸
    await set("2026-12-02", "다른 날", 10, 10);
    const day = await w.getWorkoutDay("2026-12-01");
    expect(
      day.exercises.map((e) => [
        e.name,
        e.sets.map((s) => `${s.weightKg}x${s.reps}`),
        e.volume,
      ]),
    ).toEqual([
      ["스쿼트", ["100x5", "100x5"], 1000],
      ["벤치프레스", ["60x10"], 600],
      ["턱걸이", ["0x8"], 0],
    ]);
    expect([day.setCount, day.volume]).toEqual([4, 1600]);
  });

  test("세트 지우기(없으면 false)", async () => {
    const { id } = await set("2026-12-03", "데드리프트", 140, 3);
    expect(await w.deleteSet(id)).toBe(true);
    expect(await w.deleteSet(id)).toBe(false);
    expect((await w.getWorkoutDay("2026-12-03")).exercises).toEqual([]);
  });

  test("달력용: 날짜별 종목 수·세트 수", async () => {
    const m = await w.workoutDaysBetween("2026-12-01", "2026-12-31");
    expect(m.get("2026-12-01")).toEqual({ exercises: 3, sets: 4 });
    expect(m.get("2026-12-02")).toEqual({ exercises: 1, sets: 1 });
    expect(m.has("2026-12-03")).toBe(false);
  });
});

describe("빠른 입력·기록", () => {
  test("전에 한 종목 찾기: 이름에 검색어, 최근 순, 지난번 마지막 세트 값", async () => {
    await set("2026-11-01", "덤벨 플라이", 10, 12);
    await set("2026-11-03", "케이블 플라이", 20, 10);
    await set("2026-11-05", "케이블 플라이", 22.5, 8); // 케이블 플라이의 마지막 세트
    expect(await w.searchExercises("플라이")).toEqual([
      { name: "케이블 플라이", weightKg: 22.5, reps: 8 },
      { name: "덤벨 플라이", weightKg: 10, reps: 12 },
    ]);
    expect(await w.searchExercises("  ")).toEqual([]);
  });

  test("추정 1RM(Epley — 1회면 그 무게), 소수 한 자리", () => {
    expect(w.estimate1RM(100, 5)).toBe(116.7);
    expect(w.estimate1RM(100, 1)).toBe(100);
    expect(w.estimate1RM(0, 10)).toBe(0);
  });

  test("종목별 최고 기록: 최고 무게(같으면 횟수 많은 것)·그 날짜, 추정 1RM 최고, 마지막으로 한 날 — 최근 한 종목부터", async () => {
    await set("2026-10-01", "오버헤드프레스", 40, 8);
    await set("2026-10-08", "오버헤드프레스", 42.5, 5);
    await set("2026-10-15", "오버헤드프레스", 42.5, 6);
    await set("2026-10-15", "오버헤드프레스", 30, 15);
    const recs = await w.personalRecords(50);
    const ohp = recs.find((r) => r.name === "오버헤드프레스")!;
    expect(ohp).toEqual({
      name: "오버헤드프레스",
      best: { weightKg: 42.5, reps: 6, date: "2026-10-15" },
      e1rm: 51,
      lastDate: "2026-10-15",
    });
    expect(recs[0].name).toBe("다른 날"); // 12/02가 가장 최근
  });

  test("입력 검사: 종목 1~40자, 무게 0~1000(비우면 0, 소수 한 자리), 횟수 1~1000 정수", () => {
    expect(
      w.WorkoutSetSchema.safeParse({
        date: "2026-12-28",
        exercise: " 스쿼트 ",
        weightKg: "",
        reps: "5",
      }).data,
    ).toEqual({ date: "2026-12-28", exercise: "스쿼트", weightKg: 0, reps: 5 });
    expect(
      w.WorkoutSetSchema.safeParse({
        date: "2026-12-28",
        exercise: "a",
        weightKg: "62.55",
        reps: "8",
      }).data?.weightKg,
    ).toBe(62.6);
    for (const bad of [
      { exercise: "", weightKg: "10", reps: "5" },
      { exercise: "a", weightKg: "-1", reps: "5" },
      { exercise: "a", weightKg: "10", reps: "0" },
      { exercise: "a", weightKg: "10", reps: "2.5" },
      { exercise: "a", weightKg: "10", reps: "" },
    ])
      expect(
        w.WorkoutSetSchema.safeParse({ date: "2026-12-28", ...bad }).success,
      ).toBe(false);
  });
});

describe("기간 세트 목록(내보내기용)", () => {
  test("날짜 순 → 넣은 순", async () => {
    await set("2026-09-02", "둘째날", 10, 1);
    await set("2026-09-01", "첫날A", 10, 1);
    await set("2026-09-01", "첫날B", 10, 1);
    const rows = await w.listSetsBetween("2026-09-01", "2026-09-02");
    expect(rows.map((r) => r.exercise)).toEqual(["첫날A", "첫날B", "둘째날"]);
    expect(rows[0]).toEqual({
      date: "2026-09-01",
      exercise: "첫날A",
      weightKg: 10,
      reps: 1,
    });
  });
});

describe("세트 수", () => {
  test("그날 그 종목의 세트 수(추가 안내의 '몇 번째 세트')", async () => {
    await set("2026-08-01", "랫풀다운", 50, 10);
    await set("2026-08-01", "랫풀다운", 50, 10);
    await set("2026-08-01", "다른 종목", 10, 10);
    expect(await w.countSets("2026-08-01", "랫풀다운")).toBe(2);
  });
});
