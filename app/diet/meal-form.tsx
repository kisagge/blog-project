"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { PRIMARY_BTN } from "@/lib/ui";
import type { FormState } from "@/lib/form-state";
import { AMOUNTS, MEAL_LABEL, scaleFood, type Meal } from "@/lib/meal-labels";
import { addMealAction, searchFoodsAction } from "./actions";
import MealFields, { type MealFieldValues } from "./meal-fields";

type Food = {
  name: string;
  kcal: number;
  proteinG: number;
  carbsG: number | null;
  fatG: number | null;
};
type Amounts = Omit<Food, "name">;
const text = (v: number | null) => (v === null ? "" : String(v));
// 칸 값 → 숫자(비었거나 숫자가 아니면 null — 선택 칸)
const num = (v: string) =>
  v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null;

// 음식 추가: 숫자는 직접 입력이 기본. 이름을 치면 전에 먹은 음식이 아래에 뜨고, 고르면 칼로리·단백질이 채워진다
// (고쳐서 저장 가능). 목록은 보통 버튼(Tab으로 이동) + 개수 안내(aria-live) — 콤보박스 키 조작 없이도 쓰게.
// 자주 먹는 음식은 이름을 치지 않아도 바로 누르게 위에 두고, 숫자가 있으면 양(×0.5~×2)을 곱할 수 있다.
export default function MealForm({
  date,
  defaultMeal,
  frequentFoods,
}: {
  date: string;
  defaultMeal: Meal;
  frequentFoods: Food[];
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
    carbsG: "",
    fatG: "",
  });
  const [values, setValues] = useState<MealFieldValues>(empty(defaultMeal));
  const [foods, setFoods] = useState<Food[]>([]);
  const [picked, setPicked] = useState(""); // 방금 고른 이름 — 같은 이름으로 다시 찾지 않게
  const seq = useRef(0);
  // 양 배수의 기준(1인분) 값 — 누를 때마다 곱해지지 않게. 숫자를 직접 고치면 그 값이 새 기준(null = 지금 칸 값).
  const [base, setBase] = useState<Amounts | null>(null);
  const [amount, setAmount] = useState(1);

  // 저장되면 입력칸을 비우고(끼니는 그대로 — 같은 끼니를 이어 적는 경우가 많다) 이름 칸으로.
  // 결과 안내는 무엇을 넣었는지까지 — 매번 같은 "추가했습니다"면 두 번째부터 화면 읽기 프로그램이 다시 읽지 않는다.
  const [announce, setAnnounce] = useState("");
  const [lastState, setLastState] = useState(state);
  if (state !== lastState) {
    setLastState(state);
    if (state?.done) {
      setAnnounce(
        `${MEAL_LABEL[values.meal]}에 추가했습니다: ‘${values.name.trim()}’`,
      );
      setValues(empty(values.meal));
      setFoods([]);
      setBase(null);
      setAmount(1);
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
      carbsG: text(f.carbsG),
      fatG: text(f.fatG),
    });
    setFoods([]);
    setBase({
      kcal: f.kcal,
      proteinG: f.proteinG,
      carbsG: f.carbsG,
      fatG: f.fatG,
    });
    setAmount(1);
    // 채운 칼로리 칸으로(확인·수정 후 바로 추가)
    document.getElementById("add-kcal")?.focus();
  }

  const isNum = (v: string) => v.trim() !== "" && Number.isFinite(Number(v));
  const canScale = isNum(values.kcal) && isNum(values.proteinG);
  function applyAmount(by: number) {
    const b: Amounts = base ?? {
      kcal: Number(values.kcal),
      proteinG: Number(values.proteinG),
      carbsG: num(values.carbsG),
      fatG: num(values.fatG),
    };
    const scaled = scaleFood(b, by);
    setBase(b);
    setAmount(by);
    setValues({
      ...values,
      kcal: String(scaled.kcal),
      proteinG: String(scaled.proteinG),
      carbsG: text(scaled.carbsG),
      fatG: text(scaled.fatG),
    });
  }

  return (
    <form action={action} className="mt-3 flex flex-col gap-3">
      <input type="hidden" name="date" value={date} />
      {frequentFoods.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span id="frequent-label" className="text-sm font-medium">
            자주 먹는 음식
          </span>
          <ul
            aria-labelledby="frequent-label"
            className="flex flex-wrap gap-1.5 text-sm"
          >
            {frequentFoods.map((f) => (
              <li key={f.name}>
                <button
                  type="button"
                  onClick={() => pick(f)}
                  className="flex items-baseline gap-1.5 rounded-full border border-black/15 px-3 py-1 hover:bg-black/[.04] dark:border-white/20 dark:hover:bg-white/[.06]"
                >
                  {f.name}
                  <span className="text-xs text-zinc-500 tabular-nums">
                    {f.kcal}kcal
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <MealFields
        idPrefix="add"
        values={values}
        onChange={(v) => {
          if (v.name !== values.name) setPicked("");
          // 숫자를 직접 고치면 양 배수 기준을 지금 값으로(×1)
          if (
            v.kcal !== values.kcal ||
            v.proteinG !== values.proteinG ||
            v.carbsG !== values.carbsG ||
            v.fatG !== values.fatG
          ) {
            setBase(null);
            setAmount(1);
          }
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
                      onClick={() => pick(f)}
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
      {canScale && (
        <div
          role="group"
          aria-label="양"
          className="flex items-center gap-1.5 text-sm"
        >
          <span aria-hidden="true" className="mr-1 text-zinc-500">
            양
          </span>
          {AMOUNTS.map((by) => (
            <button
              key={by}
              type="button"
              aria-pressed={amount === by}
              onClick={() => applyAmount(by)}
              className={`rounded-full border px-3 py-1 tabular-nums ${
                amount === by
                  ? "border-foreground bg-foreground text-background"
                  : "border-black/15 hover:bg-black/[.04] dark:border-white/20 dark:hover:bg-white/[.06]"
              }`}
            >
              ×{by}
            </button>
          ))}
        </div>
      )}
      {state?.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
      <p role="status" className="sr-only">
        {announce}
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
