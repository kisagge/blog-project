"use server";
import { revalidatePath } from "next/cache";
import { verifySession } from "@/lib/dal";
import {
  addMeal,
  deleteMeal,
  MealInputSchema,
  searchFoods,
  updateMeal,
} from "@/lib/meals";
import { fieldErrors } from "@/lib/validation";
import { submittedValues, type FormState } from "@/lib/form-state";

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
  await deleteMeal(id);
  revalidateDay(date);
}

// 전에 먹은 음식(이름·칼로리·단백질) — 입력칸 채우기용.
export async function searchFoodsAction(query: string) {
  await verifySession();
  return searchFoods(String(query).slice(0, 40));
}
