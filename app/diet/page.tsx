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
                const day = Number(date.slice(8));
                const isToday = date === today;
                return (
                  <td key={date} className="align-top">
                    <Link
                      href={`/diet/${date}`}
                      aria-current={isToday ? "date" : undefined}
                      aria-label={`${month}월 ${day}일: ${
                        t || kg !== undefined
                          ? [
                              t &&
                                `${t.kcal.toLocaleString()}kcal, 단백질 ${t.proteinG}g`,
                              kg !== undefined && `체중 ${kg}kg`,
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
                      <span className={isToday ? "font-semibold" : ""}>
                        {day}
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
    </main>
  );
}
