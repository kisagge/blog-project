"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import ConfirmDialog from "@/app/confirm-dialog";
import type { FormState } from "@/lib/form-state";
import type { Meal } from "@/lib/meal-labels";
import { deleteMealAction, updateMealAction } from "./actions";
import MealFields, { type MealFieldValues } from "./meal-fields";

type Entry = {
  id: string;
  meal: string;
  name: string;
  kcal: number;
  proteinG: number;
  carbsG: number | null;
  fatG: number | null;
};

// 기록 한 줄: 이름·칼로리·단백질 + 수정(그 자리에서)·삭제(확인 창).
export default function MealEntryRow({
  date,
  entry,
}: {
  date: string;
  entry: Entry;
}) {
  const [editing, setEditing] = useState(false);
  const [state, action, pending] = useActionState<FormState, FormData>(
    updateMealAction.bind(null, entry.id),
    undefined,
  );
  const initial: MealFieldValues = {
    meal: entry.meal as Meal,
    name: entry.name,
    kcal: String(entry.kcal),
    proteinG: String(entry.proteinG),
    carbsG: entry.carbsG === null ? "" : String(entry.carbsG),
    fatG: entry.fatG === null ? "" : String(entry.fatG),
  };
  const [values, setValues] = useState(initial);
  const editBtn = useRef<HTMLButtonElement>(null);

  // 저장되면 편집을 닫고 "수정" 버튼으로 포커스를 돌린다.
  const [lastState, setLastState] = useState(state);
  if (state !== lastState) {
    setLastState(state);
    if (state?.done) setEditing(false);
  }
  useEffect(() => {
    if (state?.done) editBtn.current?.focus();
  }, [state]);

  if (editing)
    return (
      <li className="py-3">
        <form action={action} className="flex flex-col gap-3">
          <input type="hidden" name="date" value={date} />
          <MealFields
            idPrefix={`edit-${entry.id}`}
            values={values}
            onChange={setValues}
            errors={state?.errors}
          />
          {state?.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}
          <div className="flex gap-2 text-sm">
            <button
              type="submit"
              disabled={pending}
              className="bg-foreground text-background rounded px-3 py-1 font-medium disabled:opacity-50"
            >
              {pending ? "저장 중…" : "저장"}
            </button>
            <button
              type="button"
              onClick={() => {
                setValues(initial);
                setEditing(false);
              }}
              className="rounded border border-black/15 px-3 py-1 dark:border-white/20"
            >
              취소
            </button>
          </div>
        </form>
      </li>
    );

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm">
      <span className="min-w-0 flex-1 truncate">{entry.name}</span>
      <span className="text-zinc-600 tabular-nums dark:text-zinc-300">
        {entry.kcal.toLocaleString()} kcal · {entry.proteinG}g
        {(entry.carbsG !== null || entry.fatG !== null) && (
          <span className="block text-xs">
            탄수 {entry.carbsG === null ? "—" : `${entry.carbsG}g`} · 지방{" "}
            {entry.fatG === null ? "—" : `${entry.fatG}g`}
          </span>
        )}
      </span>
      <span className="flex gap-2">
        <button
          ref={editBtn}
          type="button"
          onClick={() => setEditing(true)}
          aria-label={`‘${entry.name}’ 수정`}
          className="text-zinc-600 hover:underline dark:text-zinc-300"
        >
          수정
        </button>
        <ConfirmDialog
          triggerLabel="삭제"
          triggerAriaLabel={`‘${entry.name}’ 삭제`}
          triggerClassName="text-red-600 hover:underline dark:text-red-400"
          title="기록을 삭제할까요?"
          desc={`‘${entry.name}’(${entry.kcal}kcal · ${entry.proteinG}g)을 지웁니다.`}
          confirmLabel="삭제"
          confirmClassName="bg-red-600"
          onConfirm={() => deleteMealAction(entry.id, date)}
        />
      </span>
    </li>
  );
}
