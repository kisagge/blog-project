// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest";

const s = vi.hoisted(() => ({
  session: { role: "member", userId: "u1" } as unknown,
  allow: true,
}));
vi.mock("@/lib/dal", () => ({ getSession: vi.fn(async () => s.session) }));
vi.mock("@/lib/rate-limit", async (orig) => ({
  ...(await orig<typeof import("@/lib/rate-limit")>()),
  allowAction: vi.fn(() => s.allow),
}));
vi.mock("@/lib/member-export", () => ({
  buildMemberExport: vi.fn(async () => ({
    exportedAt: "2027-01-01T00:00:00.000Z",
    profile: { nickname: "나" },
  })),
}));

import { GET } from "@/app/account/export/route";
import { buildMemberExport } from "@/lib/member-export";
import { allowAction } from "@/lib/rate-limit";

beforeEach(() => {
  vi.clearAllMocks();
  s.session = { role: "member", userId: "u1" };
  s.allow = true;
});

describe("내 데이터 내려받기(회원)", () => {
  test("회원 본인 데이터를 JSON 첨부 파일로(캐시 금지)", async () => {
    const res = await GET();
    expect(buildMemberExport).toHaveBeenCalledWith("u1");
    expect(allowAction).toHaveBeenCalledWith("dataExport", "u1");
    expect(res.headers.get("Content-Type")).toBe(
      "application/json; charset=utf-8",
    );
    expect(res.headers.get("Content-Disposition")).toMatch(
      /^attachment; filename="by-playground-my-data-\d{4}-\d{2}-\d{2}\.json"$/,
    );
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(JSON.parse(await res.text()).profile.nickname).toBe("나");
  });

  test("회원이 아니면 401, 너무 자주면 429", async () => {
    s.session = null;
    expect((await GET()).status).toBe(401);
    s.session = { role: "admin" };
    expect((await GET()).status).toBe(401);
    s.session = { role: "member", userId: "u1" };
    s.allow = false;
    expect((await GET()).status).toBe(429);
    expect(buildMemberExport).not.toHaveBeenCalled();
  });
});
