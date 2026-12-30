import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isMealDate } from "@/lib/meals";

// 체중 기록(관리자 개인용 — 식단 화면에서 함께). 하루(KST 날짜)에 하나, 다시 저장하면 바꾼다.

export type WeightPoint = { date: string; kg: number };

const round1 = (v: number) => Math.round(v * 10) / 10;

// 폼 값 검사(문자열). 빈 칸은 0이 아니라 "입력하세요", 20~300kg, 소수 한 자리로.
export const WeightInputSchema = z.object({
  date: z.string().refine(isMealDate, "날짜가 올바르지 않습니다."),
  kg: z
    .preprocess(
      (v) => (v === "" || v == null ? undefined : Number(v)),
      z
        .number({
          error: (iss) =>
            iss.input === undefined
              ? "체중을 입력하세요."
              : "체중을 숫자로 입력하세요.",
        })
        .min(20, "20kg 이상으로 입력하세요.")
        .max(300, "300kg 이하로 입력하세요."),
    )
    .transform(round1),
});

export async function setWeight(date: string, kg: number) {
  await prisma.weightEntry.upsert({
    where: { date },
    create: { date, kg },
    update: { kg },
  });
}

export async function deleteWeight(date: string): Promise<boolean> {
  const { count } = await prisma.weightEntry.deleteMany({ where: { date } });
  return count === 1;
}

export async function getWeight(date: string): Promise<number | null> {
  const row = await prisma.weightEntry.findUnique({
    where: { date },
    select: { kg: true },
  });
  return row?.kg ?? null;
}

// from~to(양 끝 포함) 날짜 순 — 날짜가 고정 폭 문자열이라 문자열 비교 = 날짜 비교.
export function getWeightsBetween(
  from: string,
  to: string,
): Promise<WeightPoint[]> {
  return prisma.weightEntry.findMany({
    where: { date: { gte: from, lte: to } },
    orderBy: { date: "asc" },
    select: { date: true, kg: true },
  });
}

// 추이 요약(날짜 순 목록): 최근 값, 첫 기록 대비 변화, 최저·최고. 기록이 없으면 null.
export function weightSummary(points: WeightPoint[]) {
  if (points.length === 0) return null;
  const kgs = points.map((p) => p.kg);
  const latest = points[points.length - 1];
  return {
    latest,
    change: round1(latest.kg - points[0].kg),
    min: Math.min(...kgs),
    max: Math.max(...kgs),
  };
}

const DAY_MS = 86_400_000;
const dayNum = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;

// 이동평균(날짜 순 목록): 각 기록 날짜까지 최근 window일 안에 잰 값들의 평균 — 매일 재는 체중의 오르내림
// (수분·식사)을 걸러 실제 추세를 본다. 안 잰 날은 건너뛴다(0이나 보간으로 채우지 않음).
export function movingAverage(
  points: WeightPoint[],
  window = 7,
): WeightPoint[] {
  return points.map((p, i) => {
    const end = dayNum(p.date);
    let sum = 0;
    let n = 0;
    for (let j = i; j >= 0 && end - dayNum(points[j].date) < window; j--) {
      sum += points[j].kg;
      n++;
    }
    return { date: p.date, kg: round1(sum / n) };
  });
}

// 그날 또는 그 전 가장 최근 체중(1kg당 단백질 계산용 — 매일 재지 않아도).
export function latestWeightOnOrBefore(
  date: string,
): Promise<WeightPoint | null> {
  return prisma.weightEntry.findFirst({
    where: { date: { lte: date } },
    orderBy: { date: "desc" },
    select: { date: true, kg: true },
  });
}

// 체중 1kg당 단백질(g/kg, 소수 한 자리) — 목표·달성이 아니라 계산값만.
export const proteinPerKg = (proteinG: number, kg: number) =>
  round1(proteinG / kg);
