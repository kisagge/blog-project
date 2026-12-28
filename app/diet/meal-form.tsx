"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { PRIMARY_BTN } from "@/lib/ui";
import type { FormState } from "@/lib/form-state";
import type { Meal } from "@/lib/meal-labels";
import { addMealAction, searchFoodsAction } from "./actions";
import MealFields, { type MealFieldValues } from "./meal-fields";

type Food = { name: string; kcal: number; proteinG: number };

// 음식 추가: 숫자는 직접 입력이 기본. 이름을 치면 전에 먹은 음식이 아래에 뜨고, 고르면 칼로리·단백질이 채워진다
// (고쳐서 저장 가능). 목록은 보통 버튼(Tab으로 이동) + 개수 안내(aria-live) — 콤보박스 키 조작 없이도 쓰게.
export default function MealForm({
  date,
  defaultMeal,
}: {
  date: string;
  defaultMeal: Meal;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    addMealAction,
    undefined,
  );
  const empty = (meal: Meal): MealFieldValues => ({
    meal,
    name: "",
    kcal: "",
    proteinG: "",
  });
  const [values, setValues] = useState<MealFieldValues>(empty(defaultMeal));
  const [foods, setFoods] = useState<Food[]>([]);
  const [picked, setPicked] = useState(""); // 방금 고른 이름 — 같은 이름으로 다시 찾지 않게
  const seq = useRef(0);

  // 저장되면 입력칸을 비우고(끼니는 그대로 — 같은 끼니를 이어 적는 경우가 많다) 이름 칸으로.
  const [lastState, setLastState] = useState(state);
  if (state !== lastState) {
    setLastState(state);
    if (state?.done) {
      setValues(empty(values.meal));
      setFoods([]);
    }
  }
  useEffect(() => {
    if (state?.done) document.getElementById("add-name")?.focus();
  }, [state]);

  // 이름이 바뀌면 잠깐 기다렸다가 전에 먹은 음식을 찾는다(늦게 온 이전 결과는 버림).
  useEffect(() => {
    const q = values.name.trim();
    if (!q || q === picked) return;
    const my = ++seq.current;
    const t = setTimeout(async () => {
      const res = await searchFoodsAction(q);
      if (my === seq.current) setFoods(res);
    }, 200);
    return () => clearTimeout(t);
  }, [values.name, picked]);

  const shown = values.name.trim() && values.name !== picked ? foods : [];

  function pick(f: Food) {
    setPicked(f.name);
    setValues({
      ...values,
      name: f.name,
      kcal: String(f.kcal),
      proteinG: String(f.proteinG),
    });
    setFoods([]);
  }

  return (
    <form action={action} className="mt-3 flex flex-col gap-3">
      <input type="hidden" name="date" value={date} />
      <MealFields
        idPrefix="add"
        values={values}
        onChange={(v) => {
          if (v.name !== values.name) setPicked("");
          setValues(v);
        }}
        errors={state?.errors}
        nameExtra={
          <>
            <p aria-live="polite" className="sr-only">
              {shown.length > 0 ? `전에 먹은 음식 ${shown.length}개` : ""}
            </p>
            {shown.length > 0 && (
              <ul
                aria-label="전에 먹은 음식"
                className="flex flex-col rounded-md border border-black/15 text-sm dark:border-white/20"
              >
                {shown.map((f) => (
                  <li key={f.name}>
                    <button
                      type="button"
                      onClick={() => {
                        pick(f);
                        // 채운 칼로리 칸으로(확인·수정 후 바로 추가)
                        document.getElementById("add-kcal")?.focus();
                      }}
                      className="flex w-full justify-between gap-3 px-3 py-1.5 text-left hover:bg-black/[.04] dark:hover:bg-white/[.06]"
                    >
                      <span className="truncate">{f.name}</span>
                      <span className="shrink-0 text-zinc-500 tabular-nums">
                        {f.kcal} kcal · {f.proteinG}g
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        }
      />
      {state?.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
      <p role="status" className="sr-only">
        {state?.done ? "추가했습니다." : ""}
      </p>
      <button
        type="submit"
        disabled={pending}
        className={`${PRIMARY_BTN} w-fit`}
      >
        {pending ? "추가 중…" : "추가"}
      </button>
    </form>
  );
}
