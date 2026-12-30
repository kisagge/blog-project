// 식단 보고용 순수 함수 — CSV 만들기(내보내기)와 주별 요약(월 화면). DB를 읽지 않아 서버·테스트 공용.
import type { Totals } from "@/lib/meals";
import type { WeightPoint } from "@/lib/weights";

type Cell = string | number;

// 엑셀이 수식으로 실행하는 첫 글자 — 음식 이름이 =·+·-·@로 시작하면 앞에 '를 붙여 글자로 둔다(CSV 수식 주입 방지).
const FORMULA_START = /^[=+\-@\t\r]/;

function csvCell(v: Cell): string {
  if (typeof v === "number") return String(v);
  const s = FORMULA_START.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// CSV(RFC 4180, CRLF) + BOM — BOM이 없으면 엑셀이 UTF-8 한글을 깨뜨린다.
export function toCsv(header: string[], rows: Cell[][]): string {
  return (
    "﻿" +
    [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") +
    "\r\n"
  );
}

const DAY_MS = 86_400_000;
const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (date: string) => Date.parse(`${date}T00:00:00Z`);
const round1 = (v: number) => Math.round(v * 10) / 10;

export type WeekSummary = {
  start: string; // 월요일
  end: string; // 일요일
  days: number; // 기록한 날 수(오늘 제외)
  kcal: number | null; // 하루 평균(기록한 날만)
  proteinG: number | null;
  kg: number | null; // 그 주 평균 체중
  kgChange: number | null; // 지난주 평균 체중 대비
};

// 최근 weeks주(월요일 시작, 이번 주 포함, 최근 주가 위). 먹은 양은 기록한 날만·먹는 중인 오늘은 빼고,
// 체중은 그날 재면 끝이라 오늘도 넣는다. 체중 변화는 바로 전 주 평균과 비교(전 주에 기록이 없으면 null).
export function summarizeWeeks({
  today,
  totals,
  weights,
  weeks,
}: {
  today: string;
  totals: Map<string, Totals>;
  weights: WeightPoint[];
  weeks: number;
}): WeekSummary[] {
  const t = dayMs(today);
  const monday = t - ((new Date(t).getUTCDay() + 6) % 7) * DAY_MS;
  // 한 주 더(가장 오래된 주의 변화 계산용) 만들고 마지막에 뺀다
  const rows = Array.from({ length: weeks + 1 }, (_, i) => {
    const s = monday - i * 7 * DAY_MS;
    const start = toDay(s);
    const end = toDay(s + 6 * DAY_MS);
    const eaten = [...totals].filter(
      ([d]) => d >= start && d <= end && d < today,
    );
    const kgs = weights
      .filter((w) => w.date >= start && w.date <= end)
      .map((w) => w.kg);
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    return {
      start,
      end,
      days: eaten.length,
      kcal: eaten.length ? Math.round(avg(eaten.map(([, v]) => v.kcal))) : null,
      proteinG: eaten.length
        ? round1(avg(eaten.map(([, v]) => v.proteinG)))
        : null,
      kg: kgs.length ? round1(avg(kgs)) : null,
    };
  });
  return rows.slice(0, weeks).map((r, i) => {
    const prev = rows[i + 1].kg;
    return {
      ...r,
      kgChange: r.kg !== null && prev !== null ? round1(r.kg - prev) : null,
    };
  });
}
