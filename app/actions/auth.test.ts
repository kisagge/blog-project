import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/session", () => ({
  createAdminSession: vi.fn(),
  deleteSession: vi.fn(),
}));
vi.mock("@/lib/admin-user", () => ({
  ensureAdminUser: vi.fn(async () => ({ sessionVersion: 4 })),
  consumeTotpStep: vi.fn(async () => true),
}));
vi.mock("@/lib/client-ip", () => ({
  getClientIp: vi.fn(async () => "1.2.3.4"),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

import { login } from "@/app/actions/auth";
import { createAdminSession } from "@/lib/session";
import { getClientIp } from "@/lib/client-ip";
import { ACTION_LIMITS, TOO_MANY_REQUESTS } from "@/lib/rate-limit";
import { formData } from "@/test/helpers";
import { consumeTotpStep } from "@/lib/admin-user";
import { generateTotp } from "@/lib/totp";

const cas = vi.mocked(createAdminSession);
const gci = vi.mocked(getClientIp);

beforeEach(() => {
  vi.stubEnv("ADMIN_PASSWORD", "correct-horse");
  vi.stubEnv("ADMIN_TOTP_SECRET", "");
  cas.mockClear();
  vi.mocked(consumeTotpStep).mockClear();
});

describe("관리자 login", () => {
  test("올바른 비밀번호 → 세션 생성 후 /admin", async () => {
    gci.mockResolvedValue("admin-ok");
    await expect(
      login(undefined, formData({ password: "correct-horse" })),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(cas).toHaveBeenCalledTimes(1);
    expect(cas).toHaveBeenCalledWith(4); // 시스템 계정의 현재 세션 버전으로 발급
  });

  test("틀린 비밀번호 → 에러, 세션 없음", async () => {
    gci.mockResolvedValue("admin-wrong");
    expect(await login(undefined, formData({ password: "nope" }))).toEqual({
      error: "비밀번호가 올바르지 않습니다.",
    });
    expect(cas).not.toHaveBeenCalled();
  });

  test("ADMIN_PASSWORD 미설정이면 빈 비밀번호로도 로그인 불가", async () => {
    vi.stubEnv("ADMIN_PASSWORD", "");
    gci.mockResolvedValue("admin-empty");
    expect(await login(undefined, formData({ password: "" }))).toEqual({
      error: "비밀번호가 올바르지 않습니다.",
    });
    expect(cas).not.toHaveBeenCalled();
  });

  test("레이트리밋: IP당 한도 초과 시 정답이어도 차단", async () => {
    gci.mockResolvedValue("admin-brute");
    const { limit } = ACTION_LIMITS.adminLogin;
    for (let i = 0; i < limit; i++)
      await login(undefined, formData({ password: `guess-${i}` }));
    expect(
      await login(undefined, formData({ password: "correct-horse" })),
    ).toEqual({
      error: TOO_MANY_REQUESTS,
    });
    expect(cas).not.toHaveBeenCalled();
  });
});

describe("관리자 login — 2단계 인증 코드 재사용 방지", () => {
  const SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  beforeEach(() => {
    vi.stubEnv("ADMIN_TOTP_SECRET", SECRET);
  });

  test("맞는 비밀번호·코드 → 코드의 스텝을 사용 처리하고 로그인", async () => {
    gci.mockResolvedValue("totp-ok");
    const code = generateTotp(SECRET, Date.now());
    await expect(
      login(undefined, formData({ password: "correct-horse", code })),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(consumeTotpStep).toHaveBeenCalledWith(
      Math.floor(Date.now() / 30_000),
    );
    expect(cas).toHaveBeenCalledTimes(1);
  });

  test("이미 쓴 코드(스텝 사용 처리 실패) → 거부, 세션 없음", async () => {
    gci.mockResolvedValue("totp-replay");
    vi.mocked(consumeTotpStep).mockResolvedValueOnce(false);
    const code = generateTotp(SECRET, Date.now());
    expect(
      await login(undefined, formData({ password: "correct-horse", code })),
    ).toEqual({
      error:
        "이미 사용한 인증 코드입니다. 다음 코드가 표시되면 다시 입력하세요.",
    });
    expect(cas).not.toHaveBeenCalled();
  });

  test("비밀번호가 틀리면 코드를 사용 처리하지 않음(남이 관리자 코드를 소모시키지 못하게)", async () => {
    gci.mockResolvedValue("totp-wrongpw");
    const code = generateTotp(SECRET, Date.now());
    expect(
      await login(undefined, formData({ password: "nope", code })),
    ).toEqual({ error: "비밀번호 또는 인증 코드가 올바르지 않습니다." });
    expect(consumeTotpStep).not.toHaveBeenCalled();
  });
});

describe("관리자 로그인 — 전체 한도(여러 IP로 나눠 대입해도)", () => {
  test("IP가 달라도 전체 시도 수가 한도를 넘으면 거부", async () => {
    const { limit } = ACTION_LIMITS.adminLoginGlobal;
    for (let i = 0; i < limit; i++) {
      vi.mocked(getClientIp).mockResolvedValue(`7.7.${i}.1`);
      await login(undefined, formData({ password: "wrong" }));
    }
    vi.mocked(getClientIp).mockResolvedValue("7.7.250.1");
    expect(await login(undefined, formData({ password: "wrong" }))).toEqual({
      error: TOO_MANY_REQUESTS,
    });
  });
});
