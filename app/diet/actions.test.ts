// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/dal", () => ({ verifySession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/meals", async (orig) => ({
  ...(await orig<typeof import("@/lib/meals")>()),
  addMeal: vi.fn(async () => ({ id: "e1" })),
  updateMeal: vi.fn(async () => true),
  deleteMeal: vi.fn(async () => true),
  copyMeal: vi.fn(async () => 2),
  copyMeals: vi.fn(async () => ({
    breakfast: 2,
    lunch: 0,
    dinner: 1,
    snack: 0,
  })),
  searchFoods: vi.fn(async () => [
    { name: "닭가슴살", kcal: 165, proteinG: 31 },
  ]),
}));

vi.mock("@/lib/workouts", async (orig) => ({
  ...(await orig<typeof import("@/lib/workouts")>()),
  addSet: vi.fn(async () => ({ id: "s1" })),
  deleteSet: vi.fn(async () => true),
  countSets: vi.fn(async () => 3),
  searchExercises: vi.fn(async () => [
    { name: "스쿼트", weightKg: 100, reps: 5 },
  ]),
}));
vi.mock("@/lib/diet-reminder", () => ({
  setReminder: vi.fn(async () => undefined),
}));
vi.mock("@/lib/weights", async (orig) => ({
  ...(await orig<typeof import("@/lib/weights")>()),
  setWeight: vi.fn(async () => undefined),
  deleteWeight: vi.fn(async () => true),
}));

import {
  addMealAction,
  copyFromDateAction,
  copyMealAction,
  deleteMealAction,
  deleteWeightAction,
  addSetAction,
  deleteSetAction,
  saveRemindersAction,
  searchExercisesAction,
  saveWeightAction,
  searchFoodsAction,
  updateMealAction,
} from "@/app/diet/actions";
import { verifySession } from "@/lib/dal";
import {
  addMeal,
  copyMeal,
  copyMeals,
  deleteMeal,
  searchFoods,
  updateMeal,
} from "@/lib/meals";
import { deleteWeight, setWeight } from "@/lib/weights";
import { setReminder } from "@/lib/diet-reminder";
import { addSet, countSets, deleteSet, searchExercises } from "@/lib/workouts";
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
      carbsG: null, // 탄수·지방은 선택 — 비우면 빈 값
      fatG: null,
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
      carbsG: null,
      fatG: null,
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

  test("전날 끼니 복사: 관리자 확인 → 전날 같은 끼니를 그날로 → 그날·달력 갱신, 틀린 값은 무시", async () => {
    expect(await copyMealAction("2026-12-01", "breakfast")).toEqual({
      copied: 2,
    });
    expect(verifySession).toHaveBeenCalled();
    expect(copyMeal).toHaveBeenCalledWith(
      "2026-11-30",
      "2026-12-01",
      "breakfast",
    );
    expect(revalidatePath).toHaveBeenCalledWith("/diet/2026-12-01");
    expect(revalidatePath).toHaveBeenCalledWith("/diet");
    vi.mocked(copyMeal).mockClear();
    expect(await copyMealAction("2026-13-01", "breakfast")).toEqual({
      copied: 0,
    });
    expect(await copyMealAction("2026-12-01", "brunch")).toEqual({ copied: 0 });
    expect(copyMeal).not.toHaveBeenCalled();
  });

  test("체중 저장: 관리자 확인 → 그날 값 저장 → 그날·달력 갱신, 틀리면 오류와 입력값", async () => {
    expect(
      await saveWeightAction("2026-12-28", undefined, formData({ kg: "72.4" })),
    ).toEqual({ done: true });
    expect(verifySession).toHaveBeenCalled();
    expect(setWeight).toHaveBeenCalledWith("2026-12-28", 72.4);
    expect(revalidatePath).toHaveBeenCalledWith("/diet/2026-12-28");
    expect(revalidatePath).toHaveBeenCalledWith("/diet");
    vi.mocked(setWeight).mockClear();
    const r = await saveWeightAction(
      "2026-12-28",
      undefined,
      formData({ kg: "" }),
    );
    expect(r?.errors?.kg?.length).toBeGreaterThan(0);
    expect(r?.values).toEqual({ kg: "" });
    expect(setWeight).not.toHaveBeenCalled();
  });

  test("체중 지우기: 관리자 확인 → 지우고 갱신, 틀린 날짜는 무시", async () => {
    await deleteWeightAction("2026-12-28");
    expect(verifySession).toHaveBeenCalled();
    expect(deleteWeight).toHaveBeenCalledWith("2026-12-28");
    expect(revalidatePath).toHaveBeenCalledWith("/diet");
    vi.mocked(deleteWeight).mockClear();
    await deleteWeightAction("2026-02-30x");
    expect(deleteWeight).not.toHaveBeenCalled();
  });

  test("기록 삭제: 틀린 날짜는 무시(갱신 경로에 아무 값이나 넣지 않게)", async () => {
    await deleteMealAction("e1", "../etc");
    expect(deleteMeal).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("다른 날 가져오기: 관리자 확인 → 고른 날의 끼니를 비어 있는 끼니에 → 결과 안내, 틀린 값은 오류", async () => {
    const r = await copyFromDateAction(
      "2026-12-28",
      undefined,
      formData({ from: "2026-12-21", meal: "all" }),
    );
    expect(verifySession).toHaveBeenCalled();
    expect(copyMeals).toHaveBeenCalledWith("2026-12-21", "2026-12-28", [
      "breakfast",
      "lunch",
      "dinner",
      "snack",
    ]);
    expect(r).toEqual({
      done: true,
      message: "아침 2개, 저녁 1개를 가져왔습니다.",
    });
    expect(revalidatePath).toHaveBeenCalledWith("/diet/2026-12-28");
    vi.mocked(copyMeals).mockClear();
    expect(
      await copyFromDateAction(
        "2026-12-28",
        undefined,
        formData({ from: "2026-12-28", meal: "all" }),
      ),
    ).toEqual({ error: "다른 날짜를 골라 주세요." });
    expect(
      await copyFromDateAction(
        "2026-12-28",
        undefined,
        formData({ from: "2026-02-30", meal: "lunch" }),
      ),
    ).toEqual({ error: "날짜가 올바르지 않습니다." });
    expect(copyMeals).not.toHaveBeenCalled();
    vi.mocked(copyMeals).mockResolvedValueOnce({ lunch: 0 });
    expect(
      await copyFromDateAction(
        "2026-12-28",
        undefined,
        formData({ from: "2026-12-21", meal: "lunch" }),
      ),
    ).toEqual({
      done: true,
      message:
        "가져온 기록이 없습니다(그날 기록이 없거나, 이미 채운 끼니는 건너뜁니다).",
    });
  });

  test("기록 알림 저장: 관리자 확인 → 켜기·시각(0~23시) 저장, 체크 안 하면 끔, 틀린 시각은 오류", async () => {
    expect(
      await saveRemindersAction(
        undefined,
        formData({ weightOn: "on", weightHour: "8", mealsHour: "21" }),
      ),
    ).toEqual({ done: true, message: "알림 설정을 저장했습니다." });
    expect(verifySession).toHaveBeenCalled();
    expect(setReminder).toHaveBeenCalledWith("weight", true, 8);
    expect(setReminder).toHaveBeenCalledWith("meals", false, 21);
    vi.mocked(setReminder).mockClear();
    expect(
      await saveRemindersAction(
        undefined,
        formData({ weightHour: "24", mealsHour: "21" }),
      ),
    ).toEqual({ error: "알림 시각이 올바르지 않습니다." });
    expect(setReminder).not.toHaveBeenCalled();
  });

  test("세트 추가: 관리자 확인 → 저장 → 그날·달력 갱신, 결과 안내에 종목·몇 번째 세트, 실패하면 칸 오류와 입력값", async () => {
    const r = await addSetAction(
      "2026-12-28",
      undefined,
      formData({ exercise: "스쿼트", weightKg: "100", reps: "5" }),
    );
    expect(verifySession).toHaveBeenCalled();
    expect(addSet).toHaveBeenCalledWith({
      date: "2026-12-28",
      exercise: "스쿼트",
      weightKg: 100,
      reps: 5,
    });
    expect(r).toEqual({
      done: true,
      message: "스쿼트 3세트: 100kg × 5회를 추가했습니다.",
    });
    expect(revalidatePath).toHaveBeenCalledWith("/diet/2026-12-28");
    vi.mocked(addSet).mockClear();
    const bad = await addSetAction(
      "2026-12-28",
      undefined,
      formData({ exercise: "스쿼트", weightKg: "100", reps: "" }),
    );
    expect(bad?.errors?.reps?.length).toBeGreaterThan(0);
    expect(bad?.values).toMatchObject({ exercise: "스쿼트", weightKg: "100" });
    expect(addSet).not.toHaveBeenCalled();
    // 맨몸(무게 0)은 무게 없이 안내(몇 번째 세트인지는 서버가 그날 그 종목 세트를 세어서)
    vi.mocked(countSets).mockResolvedValueOnce(1);
    expect(
      await addSetAction(
        "2026-12-28",
        undefined,
        formData({ exercise: "턱걸이", weightKg: "", reps: "8" }),
      ),
    ).toEqual({ done: true, message: "턱걸이 1세트: 8회를 추가했습니다." });
  });

  test("세트 지우기·종목 찾기: 관리자 확인, 틀린 날짜는 무시", async () => {
    await deleteSetAction("s1", "2026-12-28");
    expect(deleteSet).toHaveBeenCalledWith("s1");
    expect(revalidatePath).toHaveBeenCalledWith("/diet/2026-12-28");
    vi.mocked(deleteSet).mockClear();
    await deleteSetAction("s1", "../x");
    expect(deleteSet).not.toHaveBeenCalled();
    expect(await searchExercisesAction("스쿼")).toEqual([
      { name: "스쿼트", weightKg: 100, reps: 5 },
    ]);
    expect(searchExercises).toHaveBeenCalledWith("스쿼");
    expect(verifySession).toHaveBeenCalledTimes(3);
  });
});
