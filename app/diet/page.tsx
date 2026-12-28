import Link from "next/link";
import { verifySession } from "@/lib/dal";
import { getMonthTotals, monthCells } from "@/lib/meals";
import { kstDay } from "@/lib/kst";

export const metadata = { title: "식단", robots: { index: false } };
export const dynamic = "force-dynamic";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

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

// 식단 월 캘린더(관리자 개인용 — 메뉴 "식단"). 날짜마다 하루 총 칼로리·단백질, 누르면 그날 기록.
export default async function DietMonthPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string }>;
}) {
  await verifySession(); // 관리자만(proxy도 막지만 페이지에서 직접 — admin-guard.test)
  const { year, month } = parseMonth((await searchParams).m);
  const [totals, today] = [await getMonthTotals(year, month), kstDay()];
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
                const day = Number(date.slice(8));
                const isToday = date === today;
                return (
                  <td key={date} className="align-top">
                    <Link
                      href={`/diet/${date}`}
                      aria-current={isToday ? "date" : undefined}
                      aria-label={
                        t
                          ? `${month}월 ${day}일: ${t.kcal.toLocaleString()}kcal, 단백질 ${t.proteinG}g`
                          : `${month}월 ${day}일: 기록 없음`
                      }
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
                    </Link>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
