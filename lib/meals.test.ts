// 식단 기록(관리자 개인용) — 끼니별 음식·칼로리·단백질, 월 캘린더의 하루 총량, 전에 먹은 음식으로 채우기.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";

let cleanup: () => Promise<void>;
let m: typeof import("@/lib/meals");

beforeAll(async () => {
  const db = await setupTestDb();
  cleanup = db.cleanup;
  m = await import("@/lib/meals");
});
afterAll(async () => {
  await cleanup();
});

describe("기록·하루 보기", () => {
  test("추가한 음식이 끼니 순서(아침→점심→저녁→간식)로, 같은 끼니는 넣은 순서로 — 하루·끼니 합계", async () => {
    await m.addMeal({
      date: "2026-12-01",
      meal: "dinner",
      name: "연어 샐러드",
      kcal: 520,
      proteinG: 38,
    });
    await m.addMeal({
      date: "2026-12-01",
      meal: "breakfast",
      name: "계란 3개",
      kcal: 230,
      proteinG: 19,
    });
    await m.addMeal({
      date: "2026-12-01",
      meal: "breakfast",
      name: "오트밀 60g",
      kcal: 290,
      proteinG: 23.5,
    });
    await m.addMeal({
      date: "2026-12-02",
      meal: "lunch",
      name: "다른 날",
      kcal: 100,
      proteinG: 1,
    });
    const day = await m.getDay("2026-12-01");
    expect(day.meals.map((g) => g.meal)).toEqual([
      "breakfast",
      "lunch",
      "dinner",
      "snack",
    ]);
    expect(day.meals[0].entries.map((e) => e.name)).toEqual([
      "계란 3개",
      "오트밀 60g",
    ]);
    expect(day.meals[0]).toMatchObject({ kcal: 520, proteinG: 42.5 });
    expect(day.meals[1].entries).toEqual([]);
    expect(day.total).toEqual({ kcal: 1040, proteinG: 80.5 });
  });

  test("수정·삭제", async () => {
    const e = await m.addMeal({
      date: "2026-12-03",
      meal: "snack",
      name: "프로틴바",
      kcal: 200,
      proteinG: 20,
    });
    expect(
      await m.updateMeal(e.id, {
        meal: "snack",
        name: "프로틴바(반)",
        kcal: 100,
        proteinG: 10,
      }),
    ).toBe(true);
    expect((await m.getDay("2026-12-03")).total).toEqual({
      kcal: 100,
      proteinG: 10,
    });
    expect(await m.deleteMeal(e.id)).toBe(true);
    expect((await m.getDay("2026-12-03")).total).toEqual({
      kcal: 0,
      proteinG: 0,
    });
    expect(await m.deleteMeal(e.id)).toBe(false); // 없는 기록
  });
});

describe("월 캘린더", () => {
  test("그 달 날짜별 총 칼로리·단백질(기록 있는 날만), 다른 달은 섞이지 않음", async () => {
    await m.addMeal({
      date: "2026-11-30",
      meal: "lunch",
      name: "지난달",
      kcal: 999,
      proteinG: 9,
    });
    await m.addMeal({
      date: "2027-01-01",
      meal: "lunch",
      name: "다음달",
      kcal: 999,
      proteinG: 9,
    });
    const month = await m.getMonthTotals(2026, 12);
    expect(month.get("2026-12-01")).toEqual({ kcal: 1040, proteinG: 80.5 });
    expect(month.get("2026-12-02")).toEqual({ kcal: 100, proteinG: 1 });
    expect(month.has("2026-11-30")).toBe(false);
    expect(month.has("2027-01-01")).toBe(false);
    expect(month.has("2026-12-03")).toBe(false); // 다 지운 날
  });

  test("달력 칸: 일요일 시작, 앞뒤 빈칸 포함 7의 배수", () => {
    const cells = m.monthCells(2026, 12); // 2026-12-01은 화요일
    expect(cells.length % 7).toBe(0);
    expect(cells.slice(0, 3)).toEqual([null, null, "2026-12-01"]);
    expect(cells.filter(Boolean)).toHaveLength(31);
    expect(m.monthCells(2027, 2).filter(Boolean)).toHaveLength(28);
  });
});

describe("전에 먹은 음식으로 채우기", () => {
  test("이름에 검색어가 들어간 음식을 이름별 가장 최근 값으로, 최근 먹은 순", async () => {
    await m.addMeal({
      date: "2026-12-10",
      meal: "lunch",
      name: "닭가슴살 100g",
      kcal: 160,
      proteinG: 30,
    });
    await m.addMeal({
      date: "2026-12-12",
      meal: "lunch",
      name: "닭가슴살 100g",
      kcal: 165,
      proteinG: 31,
    });
    await m.addMeal({
      date: "2026-12-11",
      meal: "dinner",
      name: "닭가슴살 도시락",
      kcal: 800,
      proteinG: 56,
    });
    const s = await m.searchFoods("닭가슴");
    expect(s).toEqual([
      { name: "닭가슴살 100g", kcal: 165, proteinG: 31 },
      { name: "닭가슴살 도시락", kcal: 800, proteinG: 56 },
    ]);
    expect(await m.searchFoods("  ")).toEqual([]);
    expect(await m.searchFoods("없는음식")).toEqual([]);
  });
});

describe("입력 검사", () => {
  test("날짜·끼니·이름·숫자 범위", () => {
    const ok = m.MealInputSchema.safeParse({
      date: "2026-12-28",
      meal: "lunch",
      name: " 김밥 ",
      kcal: "420",
      proteinG: "12.5",
    });
    expect(ok.success && ok.data).toEqual({
      date: "2026-12-28",
      meal: "lunch",
      name: "김밥",
      kcal: 420,
      proteinG: 12.5,
    });
    for (const bad of [
      {
        date: "2026-13-01",
        meal: "lunch",
        name: "a",
        kcal: "1",
        proteinG: "1",
      },
      {
        date: "2026-12-28",
        meal: "brunch",
        name: "a",
        kcal: "1",
        proteinG: "1",
      },
      {
        date: "2026-12-28",
        meal: "lunch",
        name: "  ",
        kcal: "1",
        proteinG: "1",
      },
      {
        date: "2026-12-28",
        meal: "lunch",
        name: "a",
        kcal: "-1",
        proteinG: "1",
      },
      {
        date: "2026-12-28",
        meal: "lunch",
        name: "a",
        kcal: "1.5",
        proteinG: "1",
      },
      {
        date: "2026-12-28",
        meal: "lunch",
        name: "a",
        kcal: "1",
        proteinG: "1001",
      },
      // 빈 칸은 0이 아니라 오류, 숫자가 아니면 오류
      { date: "2026-12-28", meal: "lunch", name: "a", kcal: "", proteinG: "1" },
      {
        date: "2026-12-28",
        meal: "lunch",
        name: "a",
        kcal: "1",
        proteinG: "abc",
      },
    ])
      expect(m.MealInputSchema.safeParse(bad).success).toBe(false);
  });

  test("시간대로 끼니 고르기(오늘 기록 기본값)", () => {
    expect(m.mealForHour(7)).toBe("breakfast");
    expect(m.mealForHour(12)).toBe("lunch");
    expect(m.mealForHour(18)).toBe("dinner");
    expect(m.mealForHour(22)).toBe("snack");
  });
});
