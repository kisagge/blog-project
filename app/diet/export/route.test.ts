// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/dal", () => ({ verifySession: vi.fn() }));
vi.mock("@/lib/meals", async (orig) => ({
  ...(await orig<typeof import("@/lib/meals")>()),
  listMealsBetween: vi.fn(async () => [
    {
      date: "2026-12-28",
      meal: "lunch",
      name: "김밥",
      kcal: 420,
      proteinG: 12.5,
      carbsG: 70,
      fatG: null,
    },
  ]),
}));
vi.mock("@/lib/weights", async (orig) => ({
  ...(await orig<typeof import("@/lib/weights")>()),
  getWeightsBetween: vi.fn(async () => [{ date: "2026-12-28", kg: 72.4 }]),
}));

vi.mock("@/lib/workouts", async (orig) => ({
  ...(await orig<typeof import("@/lib/workouts")>()),
  listSetsBetween: vi.fn(async () => [
    { date: "2026-12-28", exercise: "스쿼트", weightKg: 100, reps: 5 },
  ]),
}));

import { GET } from "@/app/diet/export/route";
import { verifySession } from "@/lib/dal";
import { listMealsBetween } from "@/lib/meals";

const req = (q: string) => new Request(`http://x/diet/export?${q}`);
// 본문: 앞 3바이트가 BOM(EF BB BF)인지 보고, 나머지를 글자로(Response.text()는 BOM을 떼어 낸다)
async function body(res: Response) {
  const bytes = new Uint8Array(await res.arrayBuffer());
  expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  return new TextDecoder().decode(bytes.slice(3));
}
beforeEach(() => vi.clearAllMocks());

describe("식단 CSV 내보내기(관리자)", () => {
  test("식단: 관리자 확인 → 기간의 끼니 기록을 CSV 첨부로", async () => {
    const res = await GET(req("kind=meals&from=2026-12-01&to=2026-12-31"));
    expect(verifySession).toHaveBeenCalled();
    expect(listMealsBetween).toHaveBeenCalledWith("2026-12-01", "2026-12-31");
    expect(res.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("Content-Disposition")).toBe(
      'attachment; filename="diet-meals-2026-12-01_2026-12-31.csv"',
    );
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect((await body(res)).split("\r\n").slice(0, 2)).toEqual([
      "날짜,끼니,음식,칼로리(kcal),단백질(g),탄수화물(g),지방(g)",
      "2026-12-28,점심,김밥,420,12.5,70,", // 적지 않은 값은 빈 칸
    ]);
  });

  test("체중 CSV", async () => {
    const res = await GET(req("kind=weights&from=2026-12-01&to=2026-12-31"));
    expect((await body(res)).split("\r\n").slice(0, 2)).toEqual([
      "날짜,체중(kg)",
      "2026-12-28,72.4",
    ]);
  });

  test("운동 CSV(세트마다 한 줄, 볼륨 포함)", async () => {
    const res = await GET(req("kind=workouts&from=2026-12-01&to=2026-12-31"));
    expect(res.headers.get("Content-Disposition")).toContain("diet-workouts-");
    expect((await body(res)).split("\r\n").slice(0, 2)).toEqual([
      "날짜,종목,무게(kg),횟수,볼륨(kg)",
      "2026-12-28,스쿼트,100,5,500",
    ]);
  });

  test("틀린 값은 400(날짜·순서·종류·너무 긴 기간)", async () => {
    for (const q of [
      "kind=meals&from=2026-02-30&to=2026-12-31",
      "kind=meals&from=2026-12-31&to=2026-12-01",
      "kind=foo&from=2026-12-01&to=2026-12-31",
      "kind=meals&from=2010-01-01&to=2026-12-31",
    ])
      expect((await GET(req(q))).status).toBe(400);
    expect(listMealsBetween).not.toHaveBeenCalled();
  });
});
