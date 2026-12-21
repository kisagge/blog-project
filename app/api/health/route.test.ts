import { describe, expect, test, vi } from "vitest";

const st = vi.hoisted(() => ({ stale: [] as string[], dbOk: true }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: vi.fn(async () => {
      if (!st.dbOk) throw new Error("down");
      return [1];
    }),
  },
}));
vi.mock("@/lib/background-task", () => ({
  staleBackgroundTasks: async () => st.stale,
}));

import { GET } from "@/app/api/health/route";

describe("헬스 체크", () => {
  test("예약 작업이 오래 성공하지 못했으면 jobs=stale(작업 이름) — 상태 코드는 200(자동 재시작 대상 아님)", async () => {
    st.stale = ["retention"];
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "ok",
      db: "ok",
      jobs: "stale",
      staleJobs: ["retention"],
    });
  });

  test("정상이면 jobs=ok, DB가 죽으면 503", async () => {
    st.stale = [];
    expect(await (await GET()).json()).toEqual({
      status: "ok",
      db: "ok",
      jobs: "ok",
    });
    st.dbOk = false;
    expect((await GET()).status).toBe(503);
    st.dbOk = true;
  });
});
