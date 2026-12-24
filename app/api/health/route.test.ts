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
const hs = vi.hoisted(() => ({
  disk: "ok" as "ok" | "low" | "full",
  write: true,
}));
vi.mock("@/lib/health", () => ({
  diskStatus: vi.fn(async () => ({
    level: hs.disk,
    freePct: 50,
    freeMb: 9000,
  })),
  writeProbe: vi.fn(async () => hs.write),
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
      disk: "ok",
      write: "ok",
    });
  });

  test("정상이면 jobs=ok, DB가 죽으면 503", async () => {
    st.stale = [];
    expect(await (await GET()).json()).toEqual({
      status: "ok",
      db: "ok",
      jobs: "ok",
      disk: "ok",
      write: "ok",
    });
    st.dbOk = false;
    expect((await GET()).status).toBe(503);
    st.dbOk = true;
  });
});

describe("디스크·쓰기 — 외부 감시가 분 단위로 알 수 있게", () => {
  const req = (q = "") => new Request(`http://x/api/health${q}`);
  test("디스크가 거의 찼거나 쓰기가 안 되면 503(외부 감시 알림), 여유가 적으면 200에 disk=low", async () => {
    hs.disk = "full";
    let res = await GET(req());
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ status: "error", disk: "full" });
    hs.disk = "low";
    res = await GET(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "ok", disk: "low" });
    hs.disk = "ok";
    hs.write = false;
    res = await GET(req());
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ write: "fail" });
    hs.write = true;
  });

  test("?shallow=1(컨테이너 헬스체크·자동 복구용)은 DB만 — 디스크가 차도 200(재시작해도 안 고쳐지는 일로 재시작 폭주 방지)", async () => {
    hs.disk = "full";
    hs.write = false;
    const res = await GET(req("?shallow=1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", db: "ok" });
    hs.disk = "ok";
    hs.write = true;
  });
});
