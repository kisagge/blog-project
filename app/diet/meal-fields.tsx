"use client";
import { INPUT_CLASS } from "@/lib/ui";

// 식단 입력칸: 포커스 때 바깥 링(전역 기본) 대신 테두리 색만 진하게 — 은은하게, 그래도 어디에 있는지는 보이게.
const FIELD = `${INPUT_CLASS} w-full focus:border-black/50 focus:shadow-none focus-visible:shadow-none dark:focus:border-white/50`;
import { MEAL_LABEL, MEALS, type Meal } from "@/lib/meal-labels";

// 식단 입력칸 묶음(추가·수정 공용): 끼니·이름·칼로리·단백질. 오류는 칸마다 연결(aria-invalid·describedby).
export type MealFieldValues = {
  meal: Meal;
  name: string;
  kcal: string;
  proteinG: string;
};

export default function MealFields({
  idPrefix,
  values,
  onChange,
  errors,
  nameExtra,
}: {
  idPrefix: string;
  values: MealFieldValues;
  onChange: (v: MealFieldValues) => void;
  errors?: Record<string, string[] | undefined>;
  nameExtra?: React.ReactNode; // 이름 칸 아래(전에 먹은 음식 목록)
}) {
  const err = (k: string) => errors?.[k]?.[0];
  const field = (k: keyof MealFieldValues) => ({
    id: `${idPrefix}-${k}`,
    name: k,
    "aria-invalid": err(k) ? (true as const) : undefined,
    "aria-describedby": err(k) ? `${idPrefix}-${k}-error` : undefined,
  });
  const errorText = (k: string) =>
    err(k) && (
      <p
        id={`${idPrefix}-${k}-error`}
        role="alert"
        className="text-xs text-red-600 dark:text-red-400"
      >
        {err(k)}
      </p>
    );
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-[6rem_1fr_6rem_6rem]">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${idPrefix}-meal`} className="text-sm font-medium">
          끼니
        </label>
        {/* 기본 화살표는 오른쪽 끝에 붙어 있어 숨기고, 안쪽으로 들인 화살표를 따로 그린다(글자색을 따라 다크 모드도) */}
        <div className="relative">
          <select
            {...field("meal")}
            value={values.meal}
            onChange={(e) =>
              onChange({ ...values, meal: e.target.value as Meal })
            }
            className={`${FIELD} appearance-none pr-9`}
          >
            {MEALS.map((m) => (
              <option key={m} value={m}>
                {MEAL_LABEL[m]}
              </option>
            ))}
          </select>
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-zinc-500"
          >
            <path
              fillRule="evenodd"
              d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.17l3.71-3.94a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
              clipRule="evenodd"
            />
          </svg>
        </div>
      </div>
      <div className="col-span-2 flex flex-col gap-1 sm:col-span-1">
        <label htmlFor={`${idPrefix}-name`} className="text-sm font-medium">
          음식 이름
        </label>
        <input
          {...field("name")}
          value={values.name}
          onChange={(e) => onChange({ ...values, name: e.target.value })}
          maxLength={60}
          autoComplete="off"
          className={FIELD}
        />
        {errorText("name")}
        {nameExtra}
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${idPrefix}-kcal`} className="text-sm font-medium">
          칼로리(kcal)
        </label>
        <input
          {...field("kcal")}
          value={values.kcal}
          onChange={(e) => onChange({ ...values, kcal: e.target.value })}
          inputMode="numeric"
          className={FIELD}
        />
        {errorText("kcal")}
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${idPrefix}-proteinG`} className="text-sm font-medium">
          단백질(g)
        </label>
        <input
          {...field("proteinG")}
          value={values.proteinG}
          onChange={(e) => onChange({ ...values, proteinG: e.target.value })}
          inputMode="decimal"
          className={FIELD}
        />
        {errorText("proteinG")}
      </div>
      {errorText("meal")}
    </div>
  );
}
