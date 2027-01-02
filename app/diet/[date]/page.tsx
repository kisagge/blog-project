import Link from "next/link";
import { notFound } from "next/navigation";
import { verifySession } from "@/lib/dal";
import {
  frequentFoods,
  getDay,
  isMealDate,
  MEAL_LABEL,
  mealForHour,
  type Meal,
} from "@/lib/meals";
import { DAY_MS, kstDay, kstHour } from "@/lib/kst";
import MealForm from "../meal-form";
import MealEntryRow from "../meal-entry-row";
import CopyMealButton from "../copy-meal-button";
import WeightForm from "../weight-form";
import { getWeight, latestWeightOnOrBefore, proteinPerKg } from "@/lib/weights";
import CopyFromDate from "../copy-from-date";
import WorkoutForm from "../workout-form";
import DeleteSetButton from "../delete-set-button";
import { getWorkoutDay } from "@/lib/workouts";

export const metadata = { title: "식단 기록", robots: { index: false } };
export const dynamic = "force-dynamic";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const shiftDay = (date: string, by: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + by * DAY_MS)
    .toISOString()
    .slice(0, 10);

// 자주 먹는 음식을 세는 기간(최근 입맛 — 오래전에 먹던 건 빠지게).
const FREQUENT_DAYS = 60;

// 하루 식단(관리자 개인용): 끼니별 음식·소계·하루 합계, 추가·수정·삭제, 빈 끼니엔 전날 같은 끼니 가져오기.
export default async function DietDayPage({
  params,
}: {
  params: Promise<{ date: string }>;
}) {
  await verifySession(); // 관리자만(데이터·주소 값을 읽기 전에 — admin-guard.test)
  const { date } = await params;
  if (!isMealDate(date)) notFound();
  const today = kstDay();
  const [day, prev, frequent, kg] = [
    await getDay(date),
    await getDay(shiftDay(date, -1)),
    await frequentFoods(shiftDay(today, -FREQUENT_DAYS)),
    await getWeight(date),
  ];
  // 1kg당 단백질: 그날 체중, 없으면 그 전 가장 최근 체중
  const basis = await latestWeightOnOrBefore(date);
  const workout = await getWorkoutDay(date);
  // 오늘 기록이면 시간대로 끼니를 골라 둔다(바꿀 수 있음), 다른 날은 아침.
  const defaultMeal: Meal =
    date === today ? mealForHour(kstHour()) : "breakfast";
  const d = new Date(`${date}T00:00:00Z`);
  const title = `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일(${WEEKDAYS[d.getUTCDay()]})`;

  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8 sm:px-6">
      <nav
        aria-label="날짜 이동"
        className="mb-4 flex items-center justify-between text-sm"
      >
        <Link
          href={`/diet/${shiftDay(date, -1)}`}
          className="hover:text-foreground rounded-full px-3 py-1 text-zinc-600 hover:bg-black/[.04] dark:text-zinc-300 dark:hover:bg-white/[.06]"
        >
          ‹ 전날
        </Link>
        <Link
          href={`/diet?m=${date.slice(0, 7)}`}
          className="hover:text-foreground rounded-full px-3 py-1 text-zinc-600 hover:bg-black/[.04] dark:text-zinc-300 dark:hover:bg-white/[.06]"
        >
          달력
        </Link>
        <Link
          href={`/diet/${shiftDay(date, 1)}`}
          className="hover:text-foreground rounded-full px-3 py-1 text-zinc-600 hover:bg-black/[.04] dark:text-zinc-300 dark:hover:bg-white/[.06]"
        >
          다음날 ›
        </Link>
      </nav>
      <h1 className="text-2xl font-semibold tracking-tight">
        {title}
        {date === today && (
          <span className="ml-2 text-sm font-normal text-zinc-500">오늘</span>
        )}
      </h1>
      <p className="mt-1 text-lg tabular-nums">
        합계 <strong>{day.total.kcal.toLocaleString()}</strong> kcal · 단백질{" "}
        <strong>{day.total.proteinG}</strong>g
        {basis && day.total.proteinG > 0 && (
          <span className="text-base text-zinc-600 dark:text-zinc-300">
            {" "}
            · {proteinPerKg(day.total.proteinG, basis.kg)}g/kg
            {basis.date !== date && (
              <span className="text-xs">
                {" "}
                ({Number(basis.date.slice(5, 7))}월{" "}
                {Number(basis.date.slice(8))}일 체중 기준)
              </span>
            )}
          </span>
        )}
      </p>
      {day.hasMacros && (
        <p className="text-sm text-zinc-600 tabular-nums dark:text-zinc-300">
          탄수화물 {day.total.carbsG}g · 지방 {day.total.fatG}g
          <span className="text-xs"> (적은 음식만 더함)</span>
        </p>
      )}
      <div className="mt-4">
        <WeightForm date={date} kg={kg} />
      </div>

      {day.meals.map((g, i) => (
        <section
          key={g.meal}
          aria-labelledby={`meal-${g.meal}`}
          className="mt-6"
        >
          <h2
            id={`meal-${g.meal}`}
            tabIndex={-1}
            className="flex items-baseline gap-2 text-lg font-semibold"
          >
            {MEAL_LABEL[g.meal]}
            <span className="text-sm font-normal text-zinc-500 tabular-nums">
              {g.kcal.toLocaleString()} kcal · {g.proteinG}g
              {day.hasMacros && ` · 탄수 ${g.carbsG}g · 지방 ${g.fatG}g`}
            </span>
          </h2>
          {g.entries.length === 0 ? (
            <>
              <p className="mt-1 text-sm text-zinc-500">기록 없음</p>
              {prev.meals[i].entries.length > 0 && (
                <CopyMealButton
                  date={date}
                  meal={g.meal}
                  count={prev.meals[i].entries.length}
                  kcal={prev.meals[i].kcal}
                />
              )}
            </>
          ) : (
            <ul className="mt-1 flex flex-col divide-y divide-black/[.06] dark:divide-white/[.1]">
              {g.entries.map((e) => (
                <MealEntryRow key={e.id} date={date} entry={e} />
              ))}
            </ul>
          )}
        </section>
      ))}

      <section
        aria-labelledby="workout-title"
        className="mt-8 border-t border-black/[.08] pt-6 dark:border-white/[.145]"
      >
        <h2
          id="workout-title"
          tabIndex={-1}
          className="flex items-baseline gap-2 text-lg font-semibold"
        >
          운동
          {workout.setCount > 0 && (
            <span className="text-sm font-normal text-zinc-600 tabular-nums dark:text-zinc-300">
              {workout.exercises.length}종목 · {workout.setCount}세트
              {workout.volume > 0 &&
                ` · 볼륨 ${workout.volume.toLocaleString()}kg`}
            </span>
          )}
        </h2>
        {workout.exercises.length === 0 ? (
          <p className="mt-1 text-sm text-zinc-500">기록 없음</p>
        ) : (
          workout.exercises.map((ex) => (
            <div key={ex.name} className="mt-3">
              <h3 className="flex items-baseline gap-2 font-medium">
                {ex.name}
                {ex.volume > 0 && (
                  <span className="text-xs font-normal text-zinc-600 tabular-nums dark:text-zinc-300">
                    볼륨 {ex.volume.toLocaleString()}kg
                  </span>
                )}
              </h3>
              <ol className="mt-1 flex flex-col divide-y divide-black/[.06] text-sm dark:divide-white/[.1]">
                {ex.sets.map((s, i) => (
                  <li
                    key={s.id}
                    className="flex items-center justify-between gap-3 py-1.5"
                  >
                    <span className="tabular-nums">
                      <span className="text-zinc-600 dark:text-zinc-300">
                        {i + 1}세트
                      </span>{" "}
                      {s.weightKg > 0 ? `${s.weightKg}kg × ` : ""}
                      {s.reps}회
                    </span>
                    <DeleteSetButton
                      id={s.id}
                      date={date}
                      label={`${ex.name} ${i + 1}세트`}
                    />
                  </li>
                ))}
              </ol>
            </div>
          ))
        )}
        <WorkoutForm date={date} />
      </section>

      <section aria-labelledby="copy-from-title" className="mt-8">
        <h2 id="copy-from-title" className="text-lg font-semibold">
          다른 날에서 가져오기
        </h2>
        <CopyFromDate date={date} />
      </section>

      <section
        aria-labelledby="meal-add"
        className="mt-8 border-t border-black/[.08] pt-6 dark:border-white/[.145]"
      >
        <h2 id="meal-add" className="text-lg font-semibold">
          음식 추가
        </h2>
        <MealForm
          date={date}
          defaultMeal={defaultMeal}
          frequentFoods={frequent}
        />
      </section>
    </main>
  );
}
