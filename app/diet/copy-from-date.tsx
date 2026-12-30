"use client";
import { startTransition, useActionState, useState } from "react";
import { INPUT_CLASS } from "@/lib/ui";
import type { FormState } from "@/lib/form-state";
import { MEAL_LABEL, MEALS } from "@/lib/meal-labels";
import { copyFromDateAction } from "./actions";
import SelectChevron from "./select-chevron";

const FIELD = `${INPUT_CLASS} focus:border-black/50 focus:shadow-none focus-visible:shadow-none dark:focus:border-white/50`;
const weekBefore = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`) - 7 * 86_400_000)
    .toISOString()
    .slice(0, 10);

// 다른 날의 끼니(하나 또는 하루 전체)를 이날로 가져오기 — 기본은 지난주 같은 요일(요일마다 비슷하게 먹는 경우).
// 이미 채운 끼니는 건너뛴다(겹쳐 들어가지 않게). 결과는 끼니별 개수로 안내.
export default function CopyFromDate({ date }: { date: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    copyFromDateAction.bind(null, date),
    undefined,
  );
  // 고른 날짜·끼니가 제출 뒤에도 남게 — 같은 날에서 다른 끼니를 이어 가져오기 쉽게. form action으로 내면
  // React 19가 폼을 초기화해 제어 중인 select까지 기본값으로 되돌아가, 제출 이벤트에서 직접 부른다.
  const [from, setFrom] = useState(weekBefore(date));
  const [meal, setMeal] = useState("all");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
      className="mt-3 flex flex-wrap items-end gap-3"
    >
      <div className="flex flex-col gap-1">
        <label htmlFor="copy-from" className="text-sm font-medium">
          가져올 날짜
        </label>
        <input
          id="copy-from"
          name="from"
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          max={date}
          required
          aria-invalid={state?.error ? true : undefined}
          aria-describedby={state?.error ? "copy-from-error" : undefined}
          className={FIELD}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="copy-meal" className="text-sm font-medium">
          가져올 끼니
        </label>
        <div className="relative">
          <select
            id="copy-meal"
            name="meal"
            value={meal}
            onChange={(e) => setMeal(e.target.value)}
            className={`${FIELD} appearance-none pr-9`}
          >
            <option value="all">전체</option>
            {MEALS.map((m) => (
              <option key={m} value={m}>
                {MEAL_LABEL[m]}
              </option>
            ))}
          </select>
          <SelectChevron />
        </div>
      </div>
      <button
        type="submit"
        disabled={pending}
        className="rounded-full border border-black/15 px-4 py-2 text-sm hover:bg-black/[.04] disabled:opacity-50 dark:border-white/20 dark:hover:bg-white/[.06]"
      >
        {pending ? "가져오는 중…" : "가져오기"}
      </button>
      {state?.error && (
        <p
          id="copy-from-error"
          role="alert"
          className="basis-full text-sm text-red-600 dark:text-red-400"
        >
          {state.error}
        </p>
      )}
      <p
        role="status"
        className="basis-full text-sm text-zinc-600 dark:text-zinc-300"
      >
        {state?.message ?? ""}
      </p>
    </form>
  );
}
