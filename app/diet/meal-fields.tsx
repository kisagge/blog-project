"use client";
import { INPUT_CLASS } from "@/lib/ui";
import SelectChevron from "./select-chevron";

// 식단 입력칸: 포커스 때 바깥 링(전역 기본) 대신 테두리 색만 진하게 — 은은하게, 그래도 어디에 있는지는 보이게.
const FIELD = `${INPUT_CLASS} w-full focus:border-black/50 focus:shadow-none focus-visible:shadow-none dark:focus:border-white/50`;
import { MEAL_LABEL, MEALS, type Meal } from "@/lib/meal-labels";

// 식단 입력칸 묶음(추가·수정 공용): 끼니·이름·칼로리·단백질 + 탄수화물·지방(선택). 오류는 칸마다 연결(aria-invalid·describedby).
export type MealFieldValues = {
  meal: Meal;
  name: string;
  kcal: string;
  proteinG: string;
  carbsG: string;
  fatG: string;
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
          <SelectChevron />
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
      {/* 선택 칸 — 넓은 화면에선 칼로리·단백질 아래 줄 */}
      {(
        [
          ["carbsG", "탄수화물(g, 선택)"],
          ["fatG", "지방(g, 선택)"],
        ] as const
      ).map(([k, label], i) => (
        <div
          key={k}
          className={`flex flex-col gap-1 ${i === 0 ? "sm:col-start-3" : ""}`}
        >
          <label htmlFor={`${idPrefix}-${k}`} className="text-sm font-medium">
            {label}
          </label>
          <input
            {...field(k)}
            value={values[k]}
            onChange={(e) => onChange({ ...values, [k]: e.target.value })}
            inputMode="decimal"
            className={FIELD}
          />
          {errorText(k)}
        </div>
      ))}
      {errorText("meal")}
    </div>
  );
}
