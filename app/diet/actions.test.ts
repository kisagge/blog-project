// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/dal", () => ({ verifySession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/meals", async (orig) => ({
  ...(await orig<typeof import("@/lib/meals")>()),
  addMeal: vi.fn(async () => ({ id: "e1" })),
  updateMeal: vi.fn(async () => true),
  deleteMeal: vi.fn(async () => true),
  searchFoods: vi.fn(async () => [
    { name: "닭가슴살", kcal: 165, proteinG: 31 },
  ]),
}));

import {
  addMealAction,
  deleteMealAction,
  searchFoodsAction,
  updateMealAction,
} from "@/app/diet/actions";
import { verifySession } from "@/lib/dal";
import { addMeal, deleteMeal, searchFoods, updateMeal } from "@/lib/meals";
import { revalidatePath } from "next/cache";
import { formData } from "@/test/helpers";

beforeEach(() => vi.clearAllMocks());

const valid = {
  date: "2026-12-28",
  meal: "lunch",
  name: "김밥",
  kcal: "420",
  proteinG: "12.5",
};

describe("식단 액션(관리자 전용)", () => {
  test("추가: 관리자 확인 → 저장 → 그날·달력 갱신, 실패하면 칸 오류와 입력값", async () => {
    expect(await addMealAction(undefined, formData(valid))).toEqual({
      done: true,
    });
    expect(verifySession).toHaveBeenCalled();
    expect(addMeal).toHaveBeenCalledWith({
      date: "2026-12-28",
      meal: "lunch",
      name: "김밥",
      kcal: 420,
      proteinG: 12.5,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/diet/2026-12-28");
    expect(revalidatePath).toHaveBeenCalledWith("/diet");
    const r = await addMealAction(undefined, formData({ ...valid, kcal: "" }));
    expect(r?.errors?.kcal?.length).toBeGreaterThan(0);
    expect(r?.values).toMatchObject({ name: "김밥", kcal: "" });
  });

  test("수정·삭제도 관리자 확인", async () => {
    expect(await updateMealAction("e1", undefined, formData(valid))).toEqual({
      done: true,
    });
    expect(updateMeal).toHaveBeenCalledWith("e1", {
      meal: "lunch",
      name: "김밥",
      kcal: 420,
      proteinG: 12.5,
    });
    await deleteMealAction("e1", "2026-12-28");
    expect(deleteMeal).toHaveBeenCalledWith("e1");
    expect(verifySession).toHaveBeenCalledTimes(2);
  });

  test("음식 검색(채우기)도 관리자만", async () => {
    expect(await searchFoodsAction("닭")).toEqual([
      { name: "닭가슴살", kcal: 165, proteinG: 31 },
    ]);
    expect(verifySession).toHaveBeenCalled();
    expect(searchFoods).toHaveBeenCalledWith("닭");
  });
});
