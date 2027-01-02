import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

// 식단 기록(관리자 개인용 — 헬스하며 하루 칼로리·단백질 총량 확인). 목표치·달성 표시는 두지 않는다(먹은 양만).
// 숫자는 직접 입력이 기본, 전에 입력한 음식을 고르면 채워진다(searchFoods). 공공 영양 DB 검색은 나중 단계.

import { MEALS, type Meal } from "@/lib/meal-labels";
export { MEAL_LABEL, MEALS, scaleFood, type Meal } from "@/lib/meal-labels";

const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
// 없는 날짜(2월 30일 등)는 Date가 다음 달로 넘겨 받아들여 — 되돌린 날짜가 같은지로 확인한다.
export const isMealDate = (s: string) =>
  DATE_RE.test(s) &&
  new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

// 숫자 칸: 비우면 "입력하세요"(z.coerce는 ""를 0으로 바꿔 빈 칸이 0kcal로 저장됐다), 숫자가 아니면 그 안내.
const blankToUndefined = (v: unknown) =>
  v === "" || v == null ? undefined : Number(v);
const numberMessages = (missing: string, notNumber: string) => ({
  error: (iss: { input?: unknown }) =>
    iss.input === undefined ? missing : notNumber,
});

// 선택 입력 g(탄수화물·지방): 비우거나 칸이 없으면 null(적지 않음 — 0과 다르다), 0~1000·소수 한 자리.
function optionalGrams(label: string) {
  return z
    .preprocess(
      (v) => (v === "" || v == null ? null : Number(v)),
      z
        .number({ error: `${label}을 숫자로 입력하세요.` })
        .min(0, "0 이상으로 입력하세요.")
        .max(1000, "1000 이하로 입력하세요.")
        .nullable(),
    )
    .transform((v) => (v === null ? null : Math.round(v * 10) / 10));
}

// 폼 값 검사(문자열로 들어옴). 이름 1~60자, 칼로리 0~10000 정수, 단백질 0~1000g 소수 한 자리.
export const MealInputSchema = z.object({
  date: z.string().refine(isMealDate, "날짜가 올바르지 않습니다."),
  meal: z.enum(MEALS, { message: "끼니를 골라 주세요." }),
  name: z
    .string()
    .trim()
    .min(1, "음식 이름을 입력하세요.")
    .max(60, "음식 이름은 60자까지입니다."),
  kcal: z.preprocess(
    blankToUndefined,
    z
      .number(
        numberMessages("칼로리를 입력하세요.", "칼로리를 숫자로 입력하세요."),
      )
      .int("칼로리는 정수로 입력하세요.")
      .min(0, "0 이상으로 입력하세요.")
      .max(10000, "10000 이하로 입력하세요."),
  ),
  proteinG: z
    .preprocess(
      blankToUndefined,
      z
        .number(
          numberMessages("단백질을 입력하세요.", "단백질을 숫자로 입력하세요."),
        )
        .min(0, "0 이상으로 입력하세요.")
        .max(1000, "1000 이하로 입력하세요."),
    )
    .transform((v) => Math.round(v * 10) / 10),
  carbsG: optionalGrams("탄수화물"),
  fatG: optionalGrams("지방"),
});
export type MealInput = z.infer<typeof MealInputSchema>;

// 오늘 기록의 기본 끼니(시간대로 — 바꿀 수 있음). 10시 전 아침, 15시 전 점심, 21시 전 저녁, 그 뒤 간식.
export function mealForHour(hour: number): Meal {
  if (hour < 10) return "breakfast";
  if (hour < 15) return "lunch";
  if (hour < 21) return "dinner";
  return "snack";
}

// 단백질 합계는 소수 오차를 한 자리로 정리(0.1 + 0.2 = 0.30000000000000004 같은 표시 방지).
const round1 = (v: number) => Math.round(v * 10) / 10;

export type Totals = { kcal: number; proteinG: number };

// 저장 값: 탄수·지방은 선택(넘기지 않으면 빈 값).
export type MealSave = Omit<MealInput, "carbsG" | "fatG"> & {
  carbsG?: number | null;
  fatG?: number | null;
};

export async function addMeal(input: MealSave) {
  return prisma.mealEntry.create({ data: input, select: { id: true } });
}

export async function updateMeal(
  id: string,
  input: Omit<MealSave, "date">,
): Promise<boolean> {
  const { count } = await prisma.mealEntry.updateMany({
    where: { id },
    data: input,
  });
  return count === 1;
}

export async function deleteMeal(id: string): Promise<boolean> {
  const { count } = await prisma.mealEntry.deleteMany({ where: { id } });
  return count === 1;
}

// 하루 보기: 끼니 순서(아침→점심→저녁→간식)로, 같은 끼니는 넣은 순서. 끼니별·하루 합계.
export async function getDay(date: string) {
  const rows = await prisma.mealEntry.findMany({
    where: { date },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      meal: true,
      name: true,
      kcal: true,
      proteinG: true,
      carbsG: true,
      fatG: true,
    },
  });
  const meals = MEALS.map((meal) => {
    const entries = rows.filter((r) => r.meal === meal);
    return {
      meal,
      entries,
      kcal: entries.reduce((s, e) => s + e.kcal, 0),
      proteinG: round1(entries.reduce((s, e) => s + e.proteinG, 0)),
      // 탄수·지방은 적은 값만 더한다(빈 값은 0이 아니라 "안 적음")
      carbsG: round1(entries.reduce((s, e) => s + (e.carbsG ?? 0), 0)),
      fatG: round1(entries.reduce((s, e) => s + (e.fatG ?? 0), 0)),
    };
  });
  return {
    meals,
    total: {
      kcal: meals.reduce((s, g) => s + g.kcal, 0),
      proteinG: round1(meals.reduce((s, g) => s + g.proteinG, 0)),
      carbsG: round1(meals.reduce((s, g) => s + g.carbsG, 0)),
      fatG: round1(meals.reduce((s, g) => s + g.fatG, 0)),
    },
    // 그날 탄수·지방을 하나라도 적었는지 — 안 적은 날은 "탄수 0g"이라고 보여 주지 않게
    hasMacros: rows.some((r) => r.carbsG !== null || r.fatG !== null),
  };
}

// 날짜별 총 칼로리·단백질(기록 있는 날만) — from~to(YYYY-MM-DD, 양 끝 포함). 날짜가 고정 폭 문자열이라 문자열 비교 = 날짜 비교.
export async function getTotalsBetween(
  from: string,
  to: string,
): Promise<Map<string, Totals>> {
  const grouped = await prisma.mealEntry.groupBy({
    by: ["date"],
    where: { date: { gte: from, lte: to } },
    _sum: { kcal: true, proteinG: true },
  });
  return new Map(
    grouped.map((g) => [
      g.date,
      { kcal: g._sum.kcal ?? 0, proteinG: round1(g._sum.proteinG ?? 0) },
    ]),
  );
}

// 월 캘린더: 그 달 날짜별 총 칼로리·단백질(기록 있는 날만).
export function getMonthTotals(year: number, month: number) {
  const mm = String(month).padStart(2, "0");
  return getTotalsBetween(`${year}-${mm}-01`, `${year}-${mm}-31`);
}

// 하루 평균 — 기록한 날만으로(안 적은 날까지 0으로 넣으면 평균이 실제보다 낮게 나온다). 기록이 없으면 null.
export function averageTotals(
  totals: Iterable<Totals>,
): (Totals & { days: number }) | null {
  const list = [...totals];
  if (list.length === 0) return null;
  const sum = list.reduce(
    (s, t) => ({ kcal: s.kcal + t.kcal, proteinG: s.proteinG + t.proteinG }),
    { kcal: 0, proteinG: 0 },
  );
  return {
    days: list.length,
    kcal: Math.round(sum.kcal / list.length),
    proteinG: round1(sum.proteinG / list.length),
  };
}

// 전날 같은 끼니를 그대로 복사(매일 비슷하게 먹는 끼니). 복사한 개수.
export async function copyMeal(
  fromDate: string,
  toDate: string,
  meal: Meal,
): Promise<number> {
  const rows = await prisma.mealEntry.findMany({
    where: { date: fromDate, meal },
    orderBy: { createdAt: "asc" },
    select: {
      name: true,
      kcal: true,
      proteinG: true,
      carbsG: true,
      fatG: true,
    },
  });
  if (rows.length === 0) return 0;
  // 대상 끼니가 비어 있을 때만 — 탭 두 개·재전송으로 두 번 와도 한 번만 들어가게(확인과 넣기를 한 트랜잭션에서,
  // 이 DB의 대화형 트랜잭션은 하나씩 돈다).
  // 넣은 순서 유지 — 같은 밀리초에 들어가 createdAt이 같아지지 않게 1ms씩 벌린다.
  const now = Date.now();
  return prisma.$transaction(async (tx) => {
    if (await tx.mealEntry.count({ where: { date: toDate, meal } })) return 0;
    await tx.mealEntry.createMany({
      data: rows.map((r, i) => ({
        ...r,
        date: toDate,
        meal,
        createdAt: new Date(now + i),
      })),
    });
    return rows.length;
  });
}

// 달력 칸(일요일 시작): 앞뒤 빈칸(null)을 포함해 7의 배수, 날짜 칸은 YYYY-MM-DD.
export function monthCells(year: number, month: number): (string | null)[] {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, "0");
  const cells: (string | null)[] = Array.from({ length: first }, () => null);
  for (let d = 1; d <= days; d++)
    cells.push(`${year}-${mm}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);
  return cells;
}

// 전에 먹은 음식 찾기: 이름에 검색어가 들어간 음식을 이름별 가장 최근 값으로, 최근 먹은 순(최대 limit개).
export async function searchFoods(query: string, limit = 8) {
  const q = query.trim();
  if (!q) return [];
  const rows = await prisma.mealEntry.findMany({
    where: { name: { contains: q } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    select: {
      name: true,
      kcal: true,
      proteinG: true,
      carbsG: true,
      fatG: true,
    },
    take: 200,
  });
  const seen = new Set<string>();
  const out: {
    name: string;
    kcal: number;
    proteinG: number;
    carbsG: number | null;
    fatG: number | null;
  }[] = [];
  for (const r of rows) {
    if (seen.has(r.name)) continue;
    seen.add(r.name);
    out.push(r);
    if (out.length >= limit) break;
  }
  return out;
}

// 다른 날의 여러 끼니를 그날로(각 끼니는 copyMeal 규칙 — 비어 있는 끼니에만). 끼니별 가져온 개수.
export async function copyMeals(
  fromDate: string,
  toDate: string,
  meals: readonly Meal[],
): Promise<Partial<Record<Meal, number>>> {
  const out: Partial<Record<Meal, number>> = {};
  for (const meal of meals) out[meal] = await copyMeal(fromDate, toDate, meal);
  return out;
}

// 기간 기록 목록(내보내기용): 날짜 순 → 끼니 순(아침→간식) → 넣은 순.
export async function listMealsBetween(from: string, to: string) {
  const rows = await prisma.mealEntry.findMany({
    where: { date: { gte: from, lte: to } },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    select: {
      date: true,
      meal: true,
      name: true,
      kcal: true,
      proteinG: true,
      carbsG: true,
      fatG: true,
    },
  });
  const order = (m: string) => MEALS.indexOf(m as Meal);
  // 날짜 안에서 끼니 순(정렬은 안정적이라 같은 끼니는 넣은 순 유지)
  return rows.sort(
    (a, b) => a.date.localeCompare(b.date) || order(a.meal) - order(b.meal),
  );
}

// 자주 먹는 음식: since(YYYY-MM-DD) 이후 많이 먹은 순(같으면 최근에 먹은 순), 값은 이름별 가장 최근 것.
export async function frequentFoods(since: string, limit = 6) {
  const grouped = await prisma.mealEntry.groupBy({
    by: ["name"],
    where: { date: { gte: since } },
    _count: { _all: true },
    _max: { date: true },
  });
  const top = grouped
    .sort(
      (a, b) =>
        b._count._all - a._count._all ||
        (b._max.date ?? "").localeCompare(a._max.date ?? ""),
    )
    .slice(0, limit);
  if (top.length === 0) return [];
  const rows = await prisma.mealEntry.findMany({
    // 기간 안의 기록만 — 상위 음식은 정의상 그 기간에 먹은 기록이 있어 결과가 같고, 해가 갈수록 전 기간을 읽지 않게
    where: { name: { in: top.map((t) => t.name) }, date: { gte: since } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    select: {
      name: true,
      kcal: true,
      proteinG: true,
      carbsG: true,
      fatG: true,
    },
  });
  return top.map((t) => rows.find((r) => r.name === t.name)!);
}
