import { verifySession } from "@/lib/dal";
import {
  isMealDate,
  listMealsBetween,
  MEAL_LABEL,
  type Meal,
} from "@/lib/meals";
import { getWeightsBetween } from "@/lib/weights";
import { toCsv } from "@/lib/diet-report";
import { listSetsBetween } from "@/lib/workouts";

export const dynamic = "force-dynamic";

const MAX_DAYS = 3660; // 한 번에 10년까지

// 식단·체중 CSV 내보내기(관리자 개인용 — proxy도 /diet/*를 막지만 여기서도 먼저 확인).
// ?kind=meals|weights|workouts&from=YYYY-MM-DD&to=YYYY-MM-DD → 첨부 파일(엑셀에서 바로 열리게 BOM).
export async function GET(req: Request) {
  await verifySession();
  const q = new URL(req.url).searchParams;
  const kind = q.get("kind");
  const from = q.get("from") ?? "";
  const to = q.get("to") ?? "";
  const span =
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
    86_400_000;
  if (
    (kind !== "meals" && kind !== "weights" && kind !== "workouts") ||
    !isMealDate(from) ||
    !isMealDate(to) ||
    span < 0 ||
    span > MAX_DAYS
  )
    return new Response("기간이나 종류가 올바르지 않습니다.", { status: 400 });

  const csv =
    kind === "meals"
      ? toCsv(
          [
            "날짜",
            "끼니",
            "음식",
            "칼로리(kcal)",
            "단백질(g)",
            "탄수화물(g)",
            "지방(g)",
          ],
          (await listMealsBetween(from, to)).map((r) => [
            r.date,
            MEAL_LABEL[r.meal as Meal] ?? r.meal,
            r.name,
            r.kcal,
            r.proteinG,
            r.carbsG ?? "", // 적지 않은 값은 빈 칸
            r.fatG ?? "",
          ]),
        )
      : kind === "workouts"
        ? toCsv(
            ["날짜", "종목", "무게(kg)", "횟수", "볼륨(kg)"],
            (await listSetsBetween(from, to)).map((s) => [
              s.date,
              s.exercise,
              s.weightKg,
              s.reps,
              Math.round(s.weightKg * s.reps * 10) / 10,
            ]),
          )
        : toCsv(
            ["날짜", "체중(kg)"],
            (await getWeightsBetween(from, to)).map((w) => [w.date, w.kg]),
          );
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="diet-${kind}-${from}_${to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
