// 끼니 이름·양 배수 — 서버(lib/meals)·브라우저(식단 입력칸) 공용이라 server-only 아님.
export const MEALS = ["breakfast", "lunch", "dinner", "snack"] as const;
export type Meal = (typeof MEALS)[number];
export const MEAL_LABEL: Record<Meal, string> = {
  breakfast: "아침",
  lunch: "점심",
  dinner: "저녁",
  snack: "간식",
};

// 양 배수(밥 반 공기 ×0.5, 두 팩 ×2): 칼로리는 정수, 단백질·탄수·지방은 소수 한 자리. 적지 않은 탄수·지방(null)은 그대로.
export const AMOUNTS = [0.5, 1, 1.5, 2] as const;
const times = (v: number, by: number) => Math.round(v * by * 10) / 10;
export function scaleFood<
  F extends {
    kcal: number;
    proteinG: number;
    carbsG?: number | null;
    fatG?: number | null;
  },
>(food: F, by: number): F {
  return {
    ...food,
    kcal: Math.round(food.kcal * by),
    proteinG: times(food.proteinG, by),
    ...(food.carbsG !== undefined && {
      carbsG: food.carbsG === null ? null : times(food.carbsG, by),
    }),
    ...(food.fatG !== undefined && {
      fatG: food.fatG === null ? null : times(food.fatG, by),
    }),
  };
}
