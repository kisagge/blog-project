import Link from "next/link";
import { verifySession } from "@/lib/dal";
import {
  averageTotals,
  getMonthTotals,
  getTotalsBetween,
  monthCells,
  type Totals,
} from "@/lib/meals";
import { DAY_MS, kstDay } from "@/lib/kst";
import {
  getWeightsBetween,
  latestWeightOnOrBefore,
  movingAverage,
  proteinPerKg,
  weightSummary,
} from "@/lib/weights";
import WeightChart from "./weight-chart";
import { summarizeWeeks } from "@/lib/diet-report";
import { INPUT_CLASS } from "@/lib/ui";
import SelectChevron from "./select-chevron";
import ReminderForm from "./reminder-form";
import { getReminders } from "@/lib/diet-reminder";
import { personalRecords, workoutDaysBetween } from "@/lib/workouts";

export const metadata = { title: "식단", robots: { index: false } };
export const dynamic = "force-dynamic";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
// 체중 추이 기간(오늘 포함) — ?w=로 고름, 기본 30일
const WEIGHT_PERIODS = [
  { days: 30, label: "30일" },
  { days: 90, label: "90일" },
  { days: 365, label: "1년" },
] as const;
const AVG_WINDOW = 7; // 이동평균 일수
const SUMMARY_WEEKS = 8; // 주별 요약 주 수
const FIELD = `${INPUT_CLASS} focus:border-black/50 focus:shadow-none focus-visible:shadow-none dark:focus:border-white/50`;
const md = (date: string) =>
  `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;

// ?m=YYYY-MM(없거나 틀리면 이번 달 — KST)
function parseMonth(m: string | undefined) {
  const match = m && /^(\d{4})-(0[1-9]|1[0-2])$/.exec(m);
  if (match) return { year: Number(match[1]), month: Number(match[2]) };
  const [y, mm] = kstDay().split("-");
  return { year: Number(y), month: Number(mm) };
}
const ym = (year: number, month: number) =>
  `${year}-${String(month).padStart(2, "0")}`;
const shift = (year: number, month: number, by: number) => {
  const d = new Date(Date.UTC(year, month - 1 + by, 1));
  return ym(d.getUTCFullYear(), d.getUTCMonth() + 1);
};
// 휴대폰 칸용 짧은 칼로리(2150 → 2.2k)
const shortKcal = (k: number) =>
  k >= 1000 ? `${(k / 1000).toFixed(1)}k` : String(k);

// 하루 평균 칸: 기록한 날만으로 낸 평균과 그 날 수.
function Average({
  label,
  avg,
  kg,
}: {
  label: string;
  avg: (Totals & { days: number }) | null;
  kg?: number; // 1kg당 단백질 계산용 체중(가장 최근)
}) {
  return (
    <div className="rounded-lg border border-black/[.08] px-3 py-2 dark:border-white/[.145]">
      <dt className="text-xs text-zinc-600 dark:text-zinc-300">{label}</dt>
      <dd className="tabular-nums">
        {avg ? (
          <>
            <span className="block">
              <span className="font-semibold">{avg.kcal.toLocaleString()}</span>{" "}
              kcal
            </span>
            <span className="block">
              단백질 <span className="font-semibold">{avg.proteinG}</span>g
              {kg && (
                <span className="text-zinc-600 dark:text-zinc-300">
                  {" "}
                  · {proteinPerKg(avg.proteinG, kg)}g/kg
                </span>
              )}
            </span>
            <span className="block text-xs text-zinc-600 dark:text-zinc-300">
              기록한 {avg.days}일
            </span>
          </>
        ) : (
          <span className="text-sm text-zinc-600 dark:text-zinc-300">
            기록 없음
          </span>
        )}
      </dd>
    </div>
  );
}

// 식단 월 캘린더(관리자 개인용 — 메뉴 "식단"). 날짜마다 하루 총 칼로리·단백질, 누르면 그날 기록.
export default async function DietMonthPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string; w?: string }>;
}) {
  await verifySession(); // 관리자만(proxy도 막지만 페이지에서 직접 — admin-guard.test)
  const sp = await searchParams;
  const { year, month } = parseMonth(sp.m);
  const period =
    WEIGHT_PERIODS.find((p) => String(p.days) === sp.w) ?? WEIGHT_PERIODS[0];
  const today = kstDay();
  // 평균은 오늘을 뺀다 — 먹는 중인 오늘(점심까지 등)이 들어가면 평균이 실제보다 낮게 나온다.
  const dayBefore = (n: number) =>
    new Date(Date.parse(`${today}T00:00:00Z`) - n * DAY_MS)
      .toISOString()
      .slice(0, 10);
  const mm = String(month).padStart(2, "0");
  const periodStart = dayBefore(period.days - 1);
  const [totals, week, monthWeights, periodWeights, latestKg] = [
    await getMonthTotals(year, month),
    await getTotalsBetween(dayBefore(7), dayBefore(1)),
    await getWeightsBetween(`${year}-${mm}-01`, `${year}-${mm}-31`),
    // 이동평균이 기간 첫날부터 맞도록 그 앞 며칠도 함께 읽고, 그리기는 기간 안만
    await getWeightsBetween(dayBefore(period.days - 1 + AVG_WINDOW - 1), today),
    await latestWeightOnOrBefore(today),
  ];
  // 주별 요약: 최근 SUMMARY_WEEKS주 + 한 주 더(가장 오래된 주의 체중 변화용)
  const summaryFrom = dayBefore((SUMMARY_WEEKS + 1) * 7 + 6);
  const weekly = summarizeWeeks({
    today,
    totals: await getTotalsBetween(summaryFrom, today),
    weights: await getWeightsBetween(summaryFrom, today),
    weeks: SUMMARY_WEEKS,
  });
  const reminders = await getReminders();
  const [monthWorkouts, weekWorkouts, records] = [
    await workoutDaysBetween(`${year}-${mm}-01`, `${year}-${mm}-31`),
    await workoutDaysBetween(summaryFrom, today),
    await personalRecords(10),
  ];
  const workoutDaysIn = (start: string, end: string) =>
    [...weekWorkouts.keys()].filter((d) => d >= start && d <= end).length;
  // 내보내기 기본 기간: 보고 있는 달(오늘까지)
  const exportFrom = `${year}-${mm}-01`;
  const monthEnd = new Date(Date.UTC(year, month, 0))
    .toISOString()
    .slice(0, 10);
  const exportTo = monthEnd < today ? monthEnd : today;
  const kgByDate = new Map(monthWeights.map((w) => [w.date, w.kg]));
  const inPeriod = (w: { date: string }) => w.date >= periodStart;
  const recentWeights = periodWeights.filter(inPeriod);
  const recentAverage = movingAverage(periodWeights, AVG_WINDOW).filter(
    inPeriod,
  );
  const weight = weightSummary(recentWeights);
  const periodHref = (days: number) =>
    `/diet?${new URLSearchParams({ ...(sp.m && { m: sp.m }), w: String(days) })}#weight-trend`;
  const monthPast = [...totals].filter(([d]) => d < today).map(([, t]) => t);
  const cells = monthCells(year, month);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) =>
    cells.slice(i * 7, i * 7 + 7),
  );

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">식단</h1>
        <Link
          href={`/diet/${today}`}
          className="rounded-full border border-black/15 px-4 py-1.5 text-sm dark:border-white/20"
        >
          오늘 기록
        </Link>
      </div>
      <section aria-labelledby="diet-average">
        <h2 id="diet-average" className="sr-only">
          하루 평균
        </h2>
        <dl className="mb-4 grid grid-cols-2 gap-2 text-sm">
          <Average
            label="최근 7일 평균"
            avg={averageTotals(week.values())}
            kg={latestKg?.kg}
          />
          <Average
            label={`${month}월 평균`}
            avg={averageTotals(monthPast)}
            kg={latestKg?.kg}
          />
        </dl>
        <p className="-mt-2 mb-4 text-xs text-zinc-600 dark:text-zinc-300">
          기록한 날만으로 낸 하루 평균이고, 먹는 중인 오늘은 뺍니다. g/kg은 가장
          최근 체중 기준입니다.
        </p>
      </section>
      <nav
        aria-label="달 이동"
        className="mb-3 flex items-center justify-between text-sm"
      >
        <Link
          href={`/diet?m=${shift(year, month, -1)}`}
          className="hover:text-foreground rounded-full px-3 py-1 text-zinc-600 hover:bg-black/[.04] dark:text-zinc-300 dark:hover:bg-white/[.06]"
        >
          ‹ 이전 달
        </Link>
        <span className="font-medium">
          {year}년 {month}월
        </span>
        <Link
          href={`/diet?m=${shift(year, month, 1)}`}
          className="hover:text-foreground rounded-full px-3 py-1 text-zinc-600 hover:bg-black/[.04] dark:text-zinc-300 dark:hover:bg-white/[.06]"
        >
          다음 달 ›
        </Link>
      </nav>
      <table className="w-full table-fixed border-separate border-spacing-1 text-xs sm:text-sm">
        <caption className="sr-only">
          {year}년 {month}월 하루 총 칼로리·단백질
        </caption>
        <thead>
          <tr>
            {WEEKDAYS.map((w) => (
              <th key={w} scope="col" className="font-normal text-zinc-500">
                {w}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, i) => (
            <tr key={i}>
              {week.map((date, j) => {
                if (!date) return <td key={j} />;
                const t = totals.get(date);
                const kg = kgByDate.get(date);
                const wo = monthWorkouts.get(date);
                const day = Number(date.slice(8));
                const isToday = date === today;
                return (
                  <td key={date} className="align-top">
                    <Link
                      href={`/diet/${date}`}
                      aria-current={isToday ? "date" : undefined}
                      aria-label={`${month}월 ${day}일: ${
                        t || kg !== undefined || wo
                          ? [
                              t &&
                                `${t.kcal.toLocaleString()}kcal, 단백질 ${t.proteinG}g`,
                              kg !== undefined && `체중 ${kg}kg`,
                              wo && `운동 ${wo.exercises}종목 ${wo.sets}세트`,
                            ]
                              .filter(Boolean)
                              .join(", ")
                          : "기록 없음"
                      }`}
                      className={`flex min-h-16 flex-col gap-0.5 rounded-md border p-1 hover:bg-black/[.03] sm:min-h-20 sm:p-1.5 dark:hover:bg-white/[.05] ${
                        isToday
                          ? "border-foreground"
                          : "border-black/[.08] dark:border-white/[.145]"
                      }`}
                    >
                      <span
                        className={`flex items-center justify-between ${isToday ? "font-semibold" : ""}`}
                      >
                        {day}
                        {/* 운동한 날 표시(뜻은 칸 이름과 아래 범례에 글자로) */}
                        {wo && (
                          <span
                            aria-hidden="true"
                            className="size-2 rounded-full bg-emerald-600 dark:bg-emerald-400"
                          />
                        )}
                      </span>
                      {t && (
                        <>
                          <span className="font-medium tabular-nums">
                            <span className="sm:hidden">
                              {shortKcal(t.kcal)}
                            </span>
                            <span className="hidden sm:inline">
                              {t.kcal.toLocaleString()} kcal
                            </span>
                          </span>
                          <span className="text-zinc-600 tabular-nums dark:text-zinc-300">
                            <span className="hidden sm:inline">단백질 </span>
                            {t.proteinG}g
                          </span>
                        </>
                      )}
                      {kg !== undefined && (
                        <span className="text-zinc-600 tabular-nums dark:text-zinc-300">
                          {kg}kg
                        </span>
                      )}
                    </Link>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p
        aria-hidden="true"
        className="mt-1 flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300"
      >
        <span className="inline-block size-2 rounded-full bg-emerald-600 dark:bg-emerald-400" />
        운동한 날
      </p>

      <section aria-labelledby="weight-trend" className="mt-8">
        <h2 id="weight-trend" className="text-lg font-semibold">
          체중 추이{" "}
          <span className="text-sm font-normal text-zinc-600 dark:text-zinc-300">
            최근 {period.label}
          </span>
        </h2>
        <nav aria-label="체중 기간" className="mt-2 mb-1">
          <ul className="flex gap-1.5 text-sm">
            {WEIGHT_PERIODS.map((p) => (
              <li key={p.days}>
                <Link
                  href={periodHref(p.days)}
                  scroll={false}
                  aria-current={p.days === period.days ? "page" : undefined}
                  className={`block rounded-full border px-3 py-1 ${
                    p.days === period.days
                      ? "border-foreground bg-foreground text-background"
                      : "border-black/15 hover:bg-black/[.04] dark:border-white/20 dark:hover:bg-white/[.06]"
                  }`}
                >
                  {p.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {weight ? (
          <>
            <p className="mt-1 mb-3 text-sm tabular-nums">
              최근 <strong>{weight.latest.kg}kg</strong> (
              {Number(weight.latest.date.slice(5, 7))}월{" "}
              {Number(weight.latest.date.slice(8))}일)
              {recentWeights.length > 1 && (
                <>
                  {" "}
                  · 기간 첫 기록보다{" "}
                  <strong>
                    {weight.change > 0 ? "+" : weight.change < 0 ? "−" : "±"}
                    {Math.abs(weight.change)}kg
                  </strong>
                </>
              )}
            </p>
            <WeightChart
              points={recentWeights}
              average={recentWeights.length > 1 ? recentAverage : undefined}
              from={periodStart}
              to={today}
            />
          </>
        ) : (
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">
            최근 {period.label} 기록이 없습니다. 날짜를 눌러 체중을 적으면
            여기에 추이가 나옵니다.
          </p>
        )}
      </section>

      <section aria-labelledby="weekly-title" className="mt-8">
        <h2 id="weekly-title" className="text-lg font-semibold">
          주별 요약{" "}
          <span className="text-sm font-normal text-zinc-600 dark:text-zinc-300">
            최근 {SUMMARY_WEEKS}주
          </span>
        </h2>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-sm tabular-nums">
            <caption className="sr-only">
              주마다 하루 평균 칼로리·단백질(기록한 날만, 오늘 제외)과 평균
              체중, 지난주 대비 변화
            </caption>
            <thead>
              <tr className="border-b border-black/[.08] text-xs text-zinc-600 dark:border-white/[.145] dark:text-zinc-300">
                <th scope="col" className="py-1.5 pr-2 font-normal">
                  주(월~일)
                </th>
                <th scope="col" className="py-1.5 pr-2 font-normal">
                  하루 평균
                </th>
                <th scope="col" className="py-1.5 font-normal">
                  평균 체중
                </th>
              </tr>
            </thead>
            <tbody>
              {weekly.map((w) => (
                <tr
                  key={w.start}
                  className="border-b border-black/[.06] dark:border-white/[.1]"
                >
                  <th scope="row" className="py-1.5 pr-2 font-normal">
                    {md(w.start)}~{md(w.end)}
                    {workoutDaysIn(w.start, w.end) > 0 && (
                      <span className="block text-xs text-zinc-600 dark:text-zinc-300">
                        운동 {workoutDaysIn(w.start, w.end)}일
                      </span>
                    )}
                  </th>
                  <td className="py-1.5 pr-2">
                    {w.kcal === null ? (
                      <span className="text-zinc-600 dark:text-zinc-300">
                        기록 없음
                      </span>
                    ) : (
                      <>
                        {w.kcal.toLocaleString()}kcal · {w.proteinG}g
                        <span className="block text-xs text-zinc-600 dark:text-zinc-300">
                          기록한 {w.days}일
                        </span>
                      </>
                    )}
                  </td>
                  <td className="py-1.5">
                    {w.kg === null ? (
                      <span className="text-zinc-600 dark:text-zinc-300">
                        —
                      </span>
                    ) : (
                      <>
                        {w.kg}kg
                        {w.kgChange !== null && (
                          <span className="block text-xs text-zinc-600 dark:text-zinc-300">
                            지난주보다{" "}
                            {w.kgChange > 0 ? "+" : w.kgChange < 0 ? "−" : "±"}
                            {Math.abs(w.kgChange)}kg
                          </span>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="records-title" className="mt-8">
        <h2 id="records-title" className="text-lg font-semibold">
          종목별 최고 기록
        </h2>
        {records.length === 0 ? (
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">
            운동 기록이 없습니다. 날짜를 눌러 세트를 적으면 여기에 종목별 최고
            기록이 나옵니다.
          </p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-sm tabular-nums">
              <caption className="sr-only">
                최근에 한 종목부터 최고 무게(같으면 횟수 많은 세트)와 추정
                1RM(Epley 공식)
              </caption>
              <thead>
                <tr className="border-b border-black/[.08] text-xs text-zinc-600 dark:border-white/[.145] dark:text-zinc-300">
                  <th scope="col" className="py-1.5 pr-2 font-normal">
                    종목
                  </th>
                  <th scope="col" className="py-1.5 pr-2 font-normal">
                    최고 무게
                  </th>
                  <th scope="col" className="py-1.5 font-normal">
                    추정 1RM
                  </th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr
                    key={r.name}
                    className="border-b border-black/[.06] dark:border-white/[.1]"
                  >
                    <th scope="row" className="py-1.5 pr-2 font-normal">
                      {r.name}
                      <span className="block text-xs text-zinc-600 dark:text-zinc-300">
                        마지막 {md(r.lastDate)}
                      </span>
                    </th>
                    <td className="py-1.5 pr-2">
                      {r.best.weightKg > 0
                        ? `${r.best.weightKg}kg × ${r.best.reps}회`
                        : `${r.best.reps}회(맨몸)`}
                      <span className="block text-xs text-zinc-600 dark:text-zinc-300">
                        {md(r.best.date)}
                      </span>
                    </td>
                    <td className="py-1.5">
                      {r.e1rm > 0 ? `${r.e1rm}kg` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="reminder-title" className="mt-8">
        <h2 id="reminder-title" className="text-lg font-semibold">
          기록 알림
        </h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">
          정한 시각이 지났는데 오늘 기록이 없으면 하루 한 번 푸시로 알려 줍니다.
          이 기기에서 알림을 켜 둬야 받습니다.
        </p>
        <ReminderForm
          reminders={reminders}
          vapidKey={process.env.VAPID_PUBLIC_KEY}
        />
      </section>

      <section aria-labelledby="export-title" className="mt-8">
        <h2 id="export-title" className="text-lg font-semibold">
          내보내기
        </h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">
          기간의 기록을 CSV 파일로 받습니다(엑셀에서 바로 열림).
        </p>
        <form
          method="get"
          action="/diet/export"
          className="mt-3 flex flex-wrap items-end gap-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="export-kind" className="text-sm font-medium">
              종류
            </label>
            <div className="relative">
              <select
                id="export-kind"
                name="kind"
                defaultValue="meals"
                className={`${FIELD} appearance-none pr-9`}
              >
                <option value="meals">식단 기록</option>
                <option value="weights">체중</option>
                <option value="workouts">운동 기록</option>
              </select>
              <SelectChevron />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="export-from" className="text-sm font-medium">
              시작일
            </label>
            <input
              id="export-from"
              name="from"
              type="date"
              required
              defaultValue={exportFrom}
              className={FIELD}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="export-to" className="text-sm font-medium">
              종료일
            </label>
            <input
              id="export-to"
              name="to"
              type="date"
              required
              defaultValue={exportTo}
              className={FIELD}
            />
          </div>
          <button
            type="submit"
            className="rounded-full border border-black/15 px-4 py-2 text-sm hover:bg-black/[.04] dark:border-white/20 dark:hover:bg-white/[.06]"
          >
            CSV 받기
          </button>
        </form>
      </section>
    </main>
  );
}
