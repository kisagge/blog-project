"use server";
import { revalidatePath } from "next/cache";
import { verifySession } from "@/lib/dal";
import {
  addMeal,
  copyMeal,
  copyMeals,
  MEAL_LABEL,
  deleteMeal,
  isMealDate,
  MEALS,
  type Meal,
  MealInputSchema,
  searchFoods,
  updateMeal,
} from "@/lib/meals";
import { fieldErrors } from "@/lib/validation";
import { submittedValues, type FormState } from "@/lib/form-state";
import { DAY_MS } from "@/lib/kst";
import { deleteWeight, setWeight, WeightInputSchema } from "@/lib/weights";
import { setReminder } from "@/lib/diet-reminder";
import {
  addSet,
  countSets,
  deleteSet,
  searchExercises,
  WorkoutSetSchema,
} from "@/lib/workouts";

// 식단 기록 액션 — 관리자 개인용(모든 액션이 먼저 verifySession).

const FIELDS = [
  "date",
  "meal",
  "name",
  "kcal",
  "proteinG",
  "carbsG",
  "fatG",
] as const;

function parse(formData: FormData) {
  return MealInputSchema.safeParse(
    Object.fromEntries(FIELDS.map((f) => [f, formData.get(f) ?? ""])),
  );
}

function revalidateDay(date: string) {
  revalidatePath(`/diet/${date}`);
  revalidatePath("/diet"); // 월 캘린더의 하루 총량
}

export async function addMealAction(
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  await verifySession();
  const parsed = parse(formData);
  if (!parsed.success)
    return {
      errors: fieldErrors(parsed.error),
      values: submittedValues(formData, FIELDS),
    };
  await addMeal(parsed.data);
  revalidateDay(parsed.data.date);
  return { done: true };
}

export async function updateMealAction(
  id: string,
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  await verifySession();
  const parsed = parse(formData);
  if (!parsed.success)
    return {
      errors: fieldErrors(parsed.error),
      values: submittedValues(formData, FIELDS),
    };
  const { date, ...input } = parsed.data;
  if (!(await updateMeal(id, input)))
    return { error: "이미 지워진 기록입니다." };
  revalidateDay(date);
  return { done: true };
}

export async function deleteMealAction(id: string, date: string) {
  await verifySession();
  if (!isMealDate(date)) return; // 갱신 경로에 아무 값이나 넣지 않게
  await deleteMeal(id);
  revalidateDay(date);
}

// 전에 먹은 음식(이름·칼로리·단백질) — 입력칸 채우기용.
export async function searchFoodsAction(query: string) {
  await verifySession();
  return searchFoods(String(query).slice(0, 40));
}

// 전날 같은 끼니를 그날로 복사(하루 화면의 "전날 아침 가져오기").
export async function copyMealAction(
  date: string,
  meal: string,
): Promise<{ copied: number }> {
  await verifySession();
  if (!isMealDate(date) || !(MEALS as readonly string[]).includes(meal))
    return { copied: 0 };
  const prev = new Date(Date.parse(`${date}T00:00:00Z`) - DAY_MS)
    .toISOString()
    .slice(0, 10);
  const copied = await copyMeal(prev, date, meal as Meal);
  revalidateDay(date);
  return { copied };
}

// 그날 체중 저장(있으면 바꿈).
export async function saveWeightAction(
  date: string,
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  await verifySession();
  const parsed = WeightInputSchema.safeParse({
    date,
    kg: formData.get("kg") ?? "",
  });
  if (!parsed.success)
    return {
      errors: fieldErrors(parsed.error),
      values: submittedValues(formData, ["kg"]),
    };
  await setWeight(parsed.data.date, parsed.data.kg);
  revalidateDay(parsed.data.date);
  return { done: true };
}

export async function deleteWeightAction(date: string) {
  await verifySession();
  if (!isMealDate(date)) return;
  await deleteWeight(date);
  revalidateDay(date);
}

// 다른 날의 끼니(하나 또는 전부)를 그날로 — 비어 있는 끼니에만. 결과는 끼니별 개수로 안내.
export async function copyFromDateAction(
  date: string,
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  await verifySession();
  const from = String(formData.get("from") ?? "");
  const meal = String(formData.get("meal") ?? "");
  if (!isMealDate(date) || !isMealDate(from))
    return { error: "날짜가 올바르지 않습니다." };
  if (from === date) return { error: "다른 날짜를 골라 주세요." };
  const meals =
    meal === "all"
      ? MEALS
      : (MEALS as readonly string[]).includes(meal)
        ? [meal as Meal]
        : null;
  if (!meals) return { error: "끼니를 골라 주세요." };
  const counts = await copyMeals(from, date, meals);
  revalidateDay(date);
  const parts = MEALS.filter((m) => (counts[m] ?? 0) > 0).map(
    (m) => `${MEAL_LABEL[m]} ${counts[m]}개`,
  );
  return {
    done: true,
    message: parts.length
      ? `${parts.join(", ")}를 가져왔습니다.`
      : "가져온 기록이 없습니다(그날 기록이 없거나, 이미 채운 끼니는 건너뜁니다).",
  };
}

// 기록 알림 설정(체중·식단 각각 켜기·KST 시). 체크하지 않은 알림은 끈다.
export async function saveRemindersAction(
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  await verifySession();
  const hourOf = (name: string) => {
    const raw = String(formData.get(name) ?? "");
    const h = Number(raw);
    return raw !== "" && Number.isInteger(h) && h >= 0 && h <= 23 ? h : null;
  };
  const weightHour = hourOf("weightHour");
  const mealsHour = hourOf("mealsHour");
  if (weightHour === null || mealsHour === null)
    return { error: "알림 시각이 올바르지 않습니다." };
  await setReminder("weight", formData.get("weightOn") === "on", weightHour);
  await setReminder("meals", formData.get("mealsOn") === "on", mealsHour);
  revalidatePath("/diet");
  return { done: true, message: "알림 설정을 저장했습니다." };
}

// 운동 세트 추가. 결과 안내에 종목·몇 번째 세트·무게×횟수(맨몸은 횟수만) — 같은 세트를 이어 넣을 때 확인하기 쉽게.
const SET_FIELDS = ["exercise", "weightKg", "reps"] as const;
export async function addSetAction(
  date: string,
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  await verifySession();
  const parsed = WorkoutSetSchema.safeParse({
    date,
    ...Object.fromEntries(SET_FIELDS.map((f) => [f, formData.get(f) ?? ""])),
  });
  if (!parsed.success)
    return {
      errors: fieldErrors(parsed.error),
      values: submittedValues(formData, SET_FIELDS),
    };
  const { exercise, weightKg, reps } = parsed.data;
  await addSet(parsed.data);
  const n = await countSets(date, exercise);
  revalidateDay(date);
  return {
    done: true,
    message: `${exercise} ${n}세트: ${weightKg > 0 ? `${weightKg}kg × ` : ""}${reps}회를 추가했습니다.`,
  };
}

export async function deleteSetAction(id: string, date: string) {
  await verifySession();
  if (!isMealDate(date)) return;
  await deleteSet(id);
  revalidateDay(date);
}

// 전에 한 종목(이름·지난번 마지막 세트) — 입력칸 채우기용.
export async function searchExercisesAction(query: string) {
  await verifySession();
  return searchExercises(String(query).slice(0, 40));
}
