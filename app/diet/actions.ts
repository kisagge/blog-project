"use server";
import { revalidatePath } from "next/cache";
import { verifySession } from "@/lib/dal";
import {
  addMeal,
  copyMeal,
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

// 식단 기록 액션 — 관리자 개인용(모든 액션이 먼저 verifySession).

const FIELDS = ["date", "meal", "name", "kcal", "proteinG"] as const;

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
