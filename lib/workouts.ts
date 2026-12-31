import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isMealDate } from "@/lib/meals";

// 운동 기록(관리자 개인용 — 식단 화면에서 함께). 세트마다 종목·무게·횟수를 적고, 하루 볼륨·달력 표시·
// 종목별 최고 기록(최고 무게·추정 1RM)을 본다. 유산소는 첫 범위에서 뺐다.

const round1 = (v: number) => Math.round(v * 10) / 10;

// 폼 값 검사(문자열). 무게를 비우면 0(맨몸), 횟수는 꼭.
export const WorkoutSetSchema = z.object({
  date: z.string().refine(isMealDate, "날짜가 올바르지 않습니다."),
  exercise: z
    .string()
    .trim()
    .min(1, "종목을 입력하세요.")
    .max(40, "종목은 40자까지입니다."),
  weightKg: z
    .preprocess(
      (v) => (v === "" || v == null ? 0 : Number(v)),
      z
        .number({ error: "무게를 숫자로 입력하세요." })
        .min(0, "0 이상으로 입력하세요.")
        .max(1000, "1000kg 이하로 입력하세요."),
    )
    .transform(round1),
  reps: z.preprocess(
    (v) => (v === "" || v == null ? undefined : Number(v)),
    z
      .number({
        error: (iss) =>
          iss.input === undefined
            ? "횟수를 입력하세요."
            : "횟수를 숫자로 입력하세요.",
      })
      .int("횟수는 정수로 입력하세요.")
      .min(1, "1회 이상으로 입력하세요.")
      .max(1000, "1000회 이하로 입력하세요."),
  ),
});
export type WorkoutSetInput = z.infer<typeof WorkoutSetSchema>;

export async function addSet(input: WorkoutSetInput) {
  return prisma.workoutSet.create({ data: input, select: { id: true } });
}

export async function deleteSet(id: string): Promise<boolean> {
  const { count } = await prisma.workoutSet.deleteMany({ where: { id } });
  return count === 1;
}

// 그날 그 종목의 세트 수(추가 안내의 "몇 번째 세트" — 탭 두 개에서 넣어도 서버 기준으로).
export function countSets(date: string, exercise: string) {
  return prisma.workoutSet.count({ where: { date, exercise } });
}

// 기간 세트 목록(내보내기용): 날짜 순 → 넣은 순.
export function listSetsBetween(from: string, to: string) {
  return prisma.workoutSet.findMany({
    where: { date: { gte: from, lte: to } },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    select: { date: true, exercise: true, weightKg: true, reps: true },
  });
}

// 하루 보기: 종목은 그날 처음 한 순서, 세트는 넣은 순서. 볼륨 = 무게 × 횟수 합.
export async function getWorkoutDay(date: string) {
  const rows = await prisma.workoutSet.findMany({
    where: { date },
    orderBy: { createdAt: "asc" },
    select: { id: true, exercise: true, weightKg: true, reps: true },
  });
  const byName = new Map<
    string,
    { id: string; weightKg: number; reps: number }[]
  >();
  for (const r of rows) {
    const list = byName.get(r.exercise) ?? [];
    list.push({ id: r.id, weightKg: r.weightKg, reps: r.reps });
    byName.set(r.exercise, list);
  }
  const exercises = [...byName].map(([name, sets]) => ({
    name,
    sets,
    volume: round1(sets.reduce((s, x) => s + x.weightKg * x.reps, 0)),
  }));
  return {
    exercises,
    setCount: rows.length,
    volume: round1(exercises.reduce((s, e) => s + e.volume, 0)),
  };
}

// 달력용: 날짜별 종목 수·세트 수(운동한 날만).
export async function workoutDaysBetween(
  from: string,
  to: string,
): Promise<Map<string, { exercises: number; sets: number }>> {
  const rows = await prisma.workoutSet.groupBy({
    by: ["date", "exercise"],
    where: { date: { gte: from, lte: to } },
    _count: { _all: true },
  });
  const out = new Map<string, { exercises: number; sets: number }>();
  for (const r of rows) {
    const d = out.get(r.date) ?? { exercises: 0, sets: 0 };
    d.exercises++;
    d.sets += r._count._all;
    out.set(r.date, d);
  }
  return out;
}

// 전에 한 종목 찾기: 이름에 검색어가 들어간 종목을 최근 순으로, 값은 그 종목의 마지막 세트(같은 무게로 이어 하기).
export async function searchExercises(query: string, limit = 8) {
  const q = query.trim();
  if (!q) return [];
  const rows = await prisma.workoutSet.findMany({
    where: { exercise: { contains: q } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    select: { exercise: true, weightKg: true, reps: true },
    take: 200,
  });
  const seen = new Set<string>();
  const out: { name: string; weightKg: number; reps: number }[] = [];
  for (const r of rows) {
    if (seen.has(r.exercise)) continue;
    seen.add(r.exercise);
    out.push({ name: r.exercise, weightKg: r.weightKg, reps: r.reps });
    if (out.length >= limit) break;
  }
  return out;
}

// 추정 1RM(Epley: 무게 × (1 + 횟수/30), 1회면 그 무게). 소수 한 자리.
export const estimate1RM = (weightKg: number, reps: number) =>
  reps === 1 ? weightKg : round1(weightKg * (1 + reps / 30));

export type PersonalRecord = {
  name: string;
  best: { weightKg: number; reps: number; date: string };
  e1rm: number;
  lastDate: string;
};

// 종목별 최고 기록: 최고 무게(같으면 횟수 많은 것, 그것도 같으면 먼저 한 날), 추정 1RM 최고, 마지막으로 한 날.
// 최근에 한 종목부터 limit개.
export async function personalRecords(limit = 10): Promise<PersonalRecord[]> {
  const rows = await prisma.workoutSet.findMany({
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    select: { exercise: true, weightKg: true, reps: true, date: true },
  });
  const recs = new Map<string, PersonalRecord>();
  for (const r of rows) {
    const cur = recs.get(r.exercise);
    const e1rm = estimate1RM(r.weightKg, r.reps);
    if (!cur) {
      recs.set(r.exercise, {
        name: r.exercise,
        best: { weightKg: r.weightKg, reps: r.reps, date: r.date },
        e1rm,
        lastDate: r.date,
      });
      continue;
    }
    if (
      r.weightKg > cur.best.weightKg ||
      (r.weightKg === cur.best.weightKg && r.reps > cur.best.reps)
    )
      cur.best = { weightKg: r.weightKg, reps: r.reps, date: r.date };
    cur.e1rm = Math.max(cur.e1rm, e1rm);
    cur.lastDate = r.date;
  }
  return [...recs.values()]
    .sort((a, b) => b.lastDate.localeCompare(a.lastDate))
    .slice(0, limit);
}
