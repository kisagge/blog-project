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
    expect(day.total).toMatchObject({ kcal: 1040, proteinG: 80.5 });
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
    expect((await m.getDay("2026-12-03")).total).toMatchObject({
      kcal: 100,
      proteinG: 10,
    });
    expect(await m.deleteMeal(e.id)).toBe(true);
    expect((await m.getDay("2026-12-03")).total).toMatchObject({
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
    expect(s).toMatchObject([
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
    expect(ok.success && ok.data).toMatchObject({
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

describe("빠른 입력 — 전날 끼니 복사·평균·자주 먹는 음식·양 배수", () => {
  test("전날 같은 끼니를 그대로 복사(다른 끼니·다른 날은 그대로), 복사한 개수", async () => {
    await m.addMeal({
      date: "2026-10-01",
      meal: "breakfast",
      name: "계란 2개",
      kcal: 155,
      proteinG: 13,
    });
    await m.addMeal({
      date: "2026-10-01",
      meal: "breakfast",
      name: "바나나",
      kcal: 90,
      proteinG: 1.1,
    });
    await m.addMeal({
      date: "2026-10-01",
      meal: "lunch",
      name: "점심은 안 옴",
      kcal: 700,
      proteinG: 30,
    });
    expect(await m.copyMeal("2026-10-01", "2026-10-02", "breakfast")).toBe(2);
    const day = await m.getDay("2026-10-02");
    expect(
      day.meals[0].entries.map((e) => [e.name, e.kcal, e.proteinG]),
    ).toEqual([
      ["계란 2개", 155, 13],
      ["바나나", 90, 1.1],
    ]);
    expect(day.total).toMatchObject({ kcal: 245, proteinG: 14.1 });
    expect((await m.getDay("2026-10-01")).total.kcal).toBe(945); // 원본 그대로
    expect(await m.copyMeal("2026-10-01", "2026-10-02", "dinner")).toBe(0);
  });

  test("기간 합계와 평균: 기록한 날만 평균(안 적은 날은 빼고), 없으면 null", async () => {
    await m.addMeal({
      date: "2026-09-10",
      meal: "lunch",
      name: "a",
      kcal: 2000,
      proteinG: 150,
    });
    await m.addMeal({
      date: "2026-09-12",
      meal: "lunch",
      name: "b",
      kcal: 1500,
      proteinG: 100.5,
    });
    await m.addMeal({
      date: "2026-09-12",
      meal: "snack",
      name: "c",
      kcal: 101,
      proteinG: 0.3,
    });
    await m.addMeal({
      date: "2026-09-20",
      meal: "lunch",
      name: "범위 밖",
      kcal: 9999,
      proteinG: 999,
    });
    const t = await m.getTotalsBetween("2026-09-06", "2026-09-12");
    expect([...t.keys()].sort()).toEqual(["2026-09-10", "2026-09-12"]);
    expect(m.averageTotals(t.values())).toEqual({
      days: 2,
      kcal: 1801,
      proteinG: 125.4,
    });
    expect(m.averageTotals([])).toBeNull();
  });

  test("자주 먹는 음식: 기준일 이후 많이 먹은 순(같으면 최근 순), 값은 가장 최근 것", async () => {
    const add = (date: string, name: string, kcal: number) =>
      m.addMeal({ date, meal: "snack", name, kcal, proteinG: 10 });
    await add("2027-02-20", "기준일 전", 1); // 세지 않음
    await add("2027-02-20", "기준일 전", 1);
    await add("2027-02-20", "기준일 전", 1);
    await add("2027-03-01", "프로틴 쉐이크", 120);
    await add("2027-03-05", "프로틴 쉐이크", 130); // 최근 값
    await add("2027-03-02", "그릭요거트", 100);
    await add("2027-03-03", "그릭요거트", 100);
    await add("2027-03-04", "견과류", 180);
    const foods = await m.frequentFoods("2027-03-01", 2);
    expect(foods).toMatchObject([
      { name: "프로틴 쉐이크", kcal: 130, proteinG: 10 },
      { name: "그릭요거트", kcal: 100, proteinG: 10 },
    ]);
  });

  test("양 배수: 칼로리는 정수, 단백질은 소수 한 자리로 반올림", () => {
    expect(m.scaleFood({ kcal: 165, proteinG: 31 }, 1.5)).toEqual({
      kcal: 248,
      proteinG: 46.5,
    });
    expect(m.scaleFood({ kcal: 155, proteinG: 13.3 }, 0.5)).toEqual({
      kcal: 78,
      proteinG: 6.7,
    });
  });
});

describe("빈틈 보완", () => {
  test("없는 날짜(2월 30일·4월 31일)는 거부 — 다음 달로 넘겨 받아들이지 않음", () => {
    for (const d of ["2026-02-30", "2026-04-31", "2025-02-29"])
      expect(m.isMealDate(d)).toBe(false);
    for (const d of ["2028-02-29", "2026-12-31", "2026-01-01"])
      expect(m.isMealDate(d)).toBe(true);
  });

  test("전날 끼니 가져오기는 대상 끼니가 비어 있을 때만(두 번 눌러도 한 번)", async () => {
    await m.addMeal({
      date: "2026-08-01",
      meal: "dinner",
      name: "저녁 한 끼",
      kcal: 600,
      proteinG: 30,
    });
    const [a, b] = await Promise.all([
      m.copyMeal("2026-08-01", "2026-08-02", "dinner"),
      m.copyMeal("2026-08-01", "2026-08-02", "dinner"),
    ]);
    expect(a + b).toBe(1);
    expect(await m.copyMeal("2026-08-01", "2026-08-02", "dinner")).toBe(0);
    expect((await m.getDay("2026-08-02")).meals[2].entries).toHaveLength(1);
  });
});

describe("다른 날 끼니 가져오기", () => {
  test("고른 끼니(또는 전부)를 비어 있는 끼니에만, 끼니별 개수", async () => {
    await m.addMeal({
      date: "2026-07-01",
      meal: "breakfast",
      name: "오트밀",
      kcal: 300,
      proteinG: 10,
    });
    await m.addMeal({
      date: "2026-07-01",
      meal: "lunch",
      name: "덮밥",
      kcal: 700,
      proteinG: 30,
    });
    await m.addMeal({
      date: "2026-07-08",
      meal: "lunch",
      name: "이미 먹음",
      kcal: 500,
      proteinG: 20,
    });
    const r = await m.copyMeals("2026-07-01", "2026-07-08", [
      "breakfast",
      "lunch",
      "dinner",
    ]);
    expect(r).toEqual({ breakfast: 1, lunch: 0, dinner: 0 }); // 점심은 이미 있어 건너뜀
    expect((await m.getDay("2026-07-08")).total).toMatchObject({
      kcal: 800,
      proteinG: 30,
    });
  });
});

describe("기간 기록 목록(내보내기용)", () => {
  test("날짜 순 → 끼니 순(아침→간식) → 넣은 순", async () => {
    await m.addMeal({
      date: "2026-06-02",
      meal: "breakfast",
      name: "둘째날 아침",
      kcal: 1,
      proteinG: 1,
    });
    await m.addMeal({
      date: "2026-06-01",
      meal: "snack",
      name: "첫날 간식",
      kcal: 1,
      proteinG: 1,
    });
    await m.addMeal({
      date: "2026-06-01",
      meal: "breakfast",
      name: "첫날 아침",
      kcal: 1,
      proteinG: 1,
    });
    const rows = await m.listMealsBetween("2026-06-01", "2026-06-02");
    expect(rows.map((r) => r.name)).toEqual([
      "첫날 아침",
      "첫날 간식",
      "둘째날 아침",
    ]);
    expect(rows[0]).toMatchObject({
      date: "2026-06-01",
      meal: "breakfast",
      name: "첫날 아침",
      kcal: 1,
      proteinG: 1,
    });
  });
});

describe("탄수화물·지방(선택 입력)", () => {
  test("입력 검사: 비우면 빈 값(null), 소수 한 자리, 0~1000", () => {
    const base = {
      date: "2026-12-28",
      meal: "lunch",
      name: "a",
      kcal: "100",
      proteinG: "10",
    };
    expect(
      m.MealInputSchema.safeParse({ ...base, carbsG: "", fatG: "" }).data,
    ).toMatchObject({
      carbsG: null,
      fatG: null,
    });
    expect(
      m.MealInputSchema.safeParse({ ...base, carbsG: "30.25", fatG: "7" }).data,
    ).toMatchObject({
      carbsG: 30.3,
      fatG: 7,
    });
    expect(m.MealInputSchema.safeParse({ ...base }).data).toMatchObject({
      carbsG: null,
      fatG: null,
    }); // 칸이 없어도
    for (const bad of [{ carbsG: "-1" }, { fatG: "1001" }, { carbsG: "abc" }])
      expect(m.MealInputSchema.safeParse({ ...base, ...bad }).success).toBe(
        false,
      );
  });

  test("하루 보기: 적은 값만 더하고(빈 값은 0으로 치지 않음 — 적었는지 표시), 끼니·하루 합계", async () => {
    await m.addMeal({
      date: "2026-05-01",
      meal: "lunch",
      name: "현미밥",
      kcal: 300,
      proteinG: 6,
      carbsG: 65,
      fatG: 2,
    });
    await m.addMeal({
      date: "2026-05-01",
      meal: "lunch",
      name: "닭가슴살",
      kcal: 165,
      proteinG: 31,
      carbsG: null,
      fatG: 3.6,
    });
    await m.addMeal({
      date: "2026-05-02",
      meal: "lunch",
      name: "기록 안 함",
      kcal: 100,
      proteinG: 1,
      carbsG: null,
      fatG: null,
    });
    const day = await m.getDay("2026-05-01");
    expect(day.meals[1]).toMatchObject({ carbsG: 65, fatG: 5.6 });
    expect(day.total).toMatchObject({ carbsG: 65, fatG: 5.6 });
    expect(day.hasMacros).toBe(true);
    expect(day.meals[1].entries.map((e) => [e.carbsG, e.fatG])).toEqual([
      [65, 2],
      [null, 3.6],
    ]);
    expect((await m.getDay("2026-05-02")).hasMacros).toBe(false);
  });

  test("전에 먹은 음식·자주 먹는 음식·복사에도 탄수·지방", async () => {
    await m.addMeal({
      date: "2026-05-10",
      meal: "snack",
      name: "그래놀라바",
      kcal: 180,
      proteinG: 4,
      carbsG: 28,
      fatG: 6,
    });
    expect(await m.searchFoods("그래놀라")).toEqual([
      { name: "그래놀라바", kcal: 180, proteinG: 4, carbsG: 28, fatG: 6 },
    ]);
    expect(await m.copyMeal("2026-05-10", "2026-05-11", "snack")).toBe(1);
    expect((await m.getDay("2026-05-11")).meals[3].entries[0]).toMatchObject({
      carbsG: 28,
      fatG: 6,
    });
  });

  test("양 배수: 적은 값만 곱하고 빈 값은 그대로", () => {
    expect(
      m.scaleFood({ kcal: 100, proteinG: 10, carbsG: 20, fatG: null }, 1.5),
    ).toEqual({
      kcal: 150,
      proteinG: 15,
      carbsG: 30,
      fatG: null,
    });
  });
});
