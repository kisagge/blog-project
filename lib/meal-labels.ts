// 끼니 이름·양 배수 — 서버(lib/meals)·브라우저(식단 입력칸) 공용이라 server-only 아님.
export const MEALS = ["breakfast", "lunch", "dinner", "snack"] as const;
export type Meal = (typeof MEALS)[number];
export const MEAL_LABEL: Record<Meal, string> = {
  breakfast: "아침",
  lunch: "점심",
  dinner: "저녁",
  snack: "간식",
};

// 양 배수(밥 반 공기 ×0.5, 두 팩 ×2): 칼로리는 정수, 단백질은 소수 한 자리.
export const AMOUNTS = [0.5, 1, 1.5, 2] as const;
export function scaleFood(
  food: { kcal: number; proteinG: number },
  by: number,
): { kcal: number; proteinG: number } {
  return {
    kcal: Math.round(food.kcal * by),
    proteinG: Math.round(food.proteinG * by * 10) / 10,
  };
}
