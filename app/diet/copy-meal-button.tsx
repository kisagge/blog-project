"use client";
import { useTransition } from "react";
import { MEAL_LABEL, type Meal } from "@/lib/meal-labels";
import { copyMealAction } from "./actions";

// 비어 있는 끼니에 전날 같은 끼니를 통째로 가져오기(매일 비슷하게 먹는 끼니). 가져오면 버튼이 사라지므로
// 그 끼니 제목으로 포커스를 옮겨 바뀐 소계를 읽게 한다.
export default function CopyMealButton({
  date,
  meal,
  count,
  kcal,
}: {
  date: string;
  meal: Meal;
  count: number;
  kcal: number;
}) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await copyMealAction(date, meal);
          document.getElementById(`meal-${meal}`)?.focus();
        })
      }
      className="mt-2 rounded-full border border-black/15 px-3 py-1 text-sm text-zinc-700 hover:bg-black/[.04] disabled:opacity-50 dark:border-white/20 dark:text-zinc-200 dark:hover:bg-white/[.06]"
    >
      {pending
        ? "가져오는 중…"
        : `전날 ${MEAL_LABEL[meal]} 가져오기 (${count}개 · ${kcal.toLocaleString()}kcal)`}
    </button>
  );
}
