import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/turnstile", () => ({ verifyTurnstile: vi.fn() }));
vi.mock("@/lib/client-ip", () => ({
  getClientIp: vi.fn(async () => "1.2.3.4"),
}));
vi.mock("@/lib/users", () => ({ createPendingUser: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ notifyAdminSignup: vi.fn() }));
vi.mock("@/lib/email-verification", () => ({
  emailVerificationEnabled: vi.fn(() => false),
  issueSignupCode: vi.fn(async () => ({
    expiresAt: new Date("2099-01-01T00:00:00Z"),
  })),
  verifySignupCode: vi.fn(),
}));
vi.mock("@/lib/signup-token", () => ({
  setSignupCookie: vi.fn(),
  getSignupCookie: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

import {
  resendSignupCode,
  signup,
  verifySignupCodeAction,
} from "@/app/signup/actions";
import {
  emailVerificationEnabled,
  issueSignupCode,
  verifySignupCode,
} from "@/lib/email-verification";
import { getSignupCookie, setSignupCookie } from "@/lib/signup-token";
import { verifyTurnstile } from "@/lib/turnstile";
import { createPendingUser } from "@/lib/users";
import { getClientIp } from "@/lib/client-ip";
import { ACTION_LIMITS, TOO_MANY_REQUESTS } from "@/lib/rate-limit";
import { formData } from "@/test/helpers";

const vt = vi.mocked(verifyTurnstile);
const cpu = vi.mocked(createPendingUser);
const gci = vi.mocked(getClientIp);

const VALID = { email: "a@x.com", nickname: "닉", password: "Abcdef1!" };
// 실패 응답은 입력 유지용 제출값을 담는다(비밀번호 제외).
const KEPT = { values: { email: "a@x.com", nickname: "닉" } };

beforeEach(() => {
  vt.mockReset();
  cpu.mockReset();
  gci.mockReset();
  gci.mockResolvedValue("1.2.3.4");
});

describe("signup action", () => {
  test("turnstile 실패 → error, 검증·생성 미진행", async () => {
    vt.mockResolvedValue(false);
    expect(await signup(undefined, formData(VALID))).toEqual({
      error: "사람 확인에 실패했습니다. 다시 시도해 주세요.",
      ...KEPT,
    });
    expect(cpu).not.toHaveBeenCalled();
  });

  test("약한 비밀번호 → zod 필드 에러, createPendingUser 미호출", async () => {
    vt.mockResolvedValue(true);
    const r = await signup(undefined, formData({ ...VALID, password: "weak" }));
    expect(r?.errors?.password?.length).toBeGreaterThan(0);
    expect(r?.values).toEqual(KEPT.values); // 비밀번호는 돌려주지 않음
    expect(cpu).not.toHaveBeenCalled();
  });

  test("createPendingUser 실패 → error", async () => {
    vt.mockResolvedValue(true);
    cpu.mockResolvedValue({ ok: false, error: "이미 가입 신청 중입니다." });
    expect(await signup(undefined, formData(VALID))).toEqual({
      error: "이미 가입 신청 중입니다.",
      ...KEPT,
    });
  });

  test("닉네임 중복은 닉네임 칸 오류(aria-invalid·설명 연결) — 폼 전체 오류가 아님", async () => {
    vt.mockResolvedValue(true);
    cpu.mockResolvedValue({ ok: false, error: "이미 사용 중인 닉네임입니다." });
    expect(await signup(undefined, formData(VALID))).toEqual({
      errors: { nickname: ["이미 사용 중인 닉네임입니다."] },
      ...KEPT,
    });
  });

  test("성공 → { done: true }(redirect 없음)", async () => {
    vt.mockResolvedValue(true);
    cpu.mockResolvedValue({ ok: true, value: { needsVerification: false } });
    expect(await signup(undefined, formData(VALID))).toEqual({ done: true });
    expect(cpu).toHaveBeenCalledWith(
      { email: "a@x.com", nickname: "닉", password: "Abcdef1!" },
      { verify: false },
    );
  });

  test("레이트리밋: IP당 한도 초과 시 차단", async () => {
    gci.mockResolvedValue("rl-signup");
    vt.mockResolvedValue(false); // 한도 내 호출은 turnstile 에러
    const { limit } = ACTION_LIMITS.signup;
    for (let i = 0; i < limit; i++) {
      const r = await signup(undefined, formData(VALID));
      expect(r?.error).not.toBe(TOO_MANY_REQUESTS);
    }
    expect(await signup(undefined, formData(VALID))).toEqual({
      error: TOO_MANY_REQUESTS,
      ...KEPT,
    });
  });
});

describe("관리자 새 가입 알림", () => {
  test("접수되면 관리자에게 알림, 실패하면 알리지 않음, 알림 실패는 가입을 막지 않음", async () => {
    const { notifyAdminSignup } = await import("@/lib/notifications");
    const n = vi.mocked(notifyAdminSignup);
    n.mockClear();
    vt.mockResolvedValue(true);
    gci.mockResolvedValue("9.9.9.9");
    cpu.mockResolvedValue({ ok: false, error: "x" });
    await signup(undefined, formData(VALID));
    expect(n).not.toHaveBeenCalled();
    cpu.mockResolvedValue({ ok: true, value: { needsVerification: false } });
    n.mockRejectedValueOnce(new Error("push down"));
    expect(await signup(undefined, formData(VALID))).toEqual({ done: true });
    expect(n).toHaveBeenCalledWith("닉");
  });
});

describe("가입 이메일 인증(SMTP 설정 시)", () => {
  beforeEach(() => {
    vi.mocked(emailVerificationEnabled).mockReturnValue(true);
    vt.mockResolvedValue(true);
  });

  test("신청 → 인증 필요면 코드 발급·단계 쿠키 후 인증 화면으로, 관리자 알림은 아직", async () => {
    const { notifyAdminSignup } = await import("@/lib/notifications");
    vi.mocked(notifyAdminSignup).mockClear();
    gci.mockResolvedValue("8.8.8.1");
    cpu.mockResolvedValue({
      ok: true,
      value: { needsVerification: true, signupNonce: "n-1" },
    });
    await expect(signup(undefined, formData(VALID))).rejects.toThrow(
      "NEXT_REDIRECT /signup/verify",
    );
    expect(cpu).toHaveBeenCalledWith(expect.anything(), { verify: true });
    expect(issueSignupCode).toHaveBeenCalledWith("a@x.com");
    // 이 신청의 번호를 쿠키에 — 같은 이메일로 남이 다시 신청하면 번호가 바뀌어 이 쿠키로는 인증되지 않는다
    expect(setSignupCookie).toHaveBeenCalledWith({
      email: "a@x.com",
      nonce: "n-1",
      expiresAt: "2099-01-01T00:00:00.000Z",
    });
    expect(notifyAdminSignup).not.toHaveBeenCalled();
  });

  test("코드 확인 성공 → 단계 쿠키에 인증 완료 기록(삭제하면 액션 뒤 재렌더에서 가입 화면으로 튕김) + 관리자 알림 + 완료", async () => {
    const { notifyAdminSignup } = await import("@/lib/notifications");
    vi.mocked(notifyAdminSignup).mockClear();
    vi.mocked(getSignupCookie).mockResolvedValue({
      email: "a@x.com",
      nonce: "n-1",
      expiresAt: "2099-01-01T00:00:00.000Z",
    });
    vi.mocked(verifySignupCode).mockResolvedValue({
      ok: true,
      value: { nickname: "닉" },
    });
    expect(
      await verifySignupCodeAction(undefined, formData({ code: "123456" })),
    ).toEqual({ done: true });
    expect(verifySignupCode).toHaveBeenCalledWith("a@x.com", "123456", "n-1");
    expect(setSignupCookie).toHaveBeenCalledWith({
      email: "a@x.com",
      nonce: "n-1",
      expiresAt: "2099-01-01T00:00:00.000Z",
      verified: true,
    });
    expect(notifyAdminSignup).toHaveBeenCalledWith("닉");
  });

  test("코드 형식 오류·틀린 코드는 안내, 쿠키 없으면 가입 화면으로", async () => {
    vi.mocked(getSignupCookie).mockResolvedValue({
      email: "b@x.com",
      expiresAt: "2099-01-01T00:00:00.000Z",
    });
    expect(
      await verifySignupCodeAction(undefined, formData({ code: "12" })),
    ).toEqual({ error: "6자리 숫자 코드를 입력하세요." });
    vi.mocked(verifySignupCode).mockResolvedValue({
      ok: false,
      error: "코드가 일치하지 않습니다.",
    });
    expect(
      await verifySignupCodeAction(undefined, formData({ code: "000000" })),
    ).toEqual({ error: "코드가 일치하지 않습니다." });
    vi.mocked(getSignupCookie).mockResolvedValue(undefined);
    await expect(
      verifySignupCodeAction(undefined, formData({ code: "000000" })),
    ).rejects.toThrow("NEXT_REDIRECT /signup");
  });

  test("코드 대입 방지: 이메일당 확인 한도", async () => {
    vi.mocked(getSignupCookie).mockResolvedValue({
      email: "brute@x.com",
      expiresAt: "2099-01-01T00:00:00.000Z",
    });
    vi.mocked(verifySignupCode).mockResolvedValue({ ok: false, error: "x" });
    gci.mockResolvedValue("8.8.8.2");
    for (let i = 0; i < ACTION_LIMITS.signupVerifyEmail.limit; i++)
      await verifySignupCodeAction(undefined, formData({ code: "000000" }));
    expect(
      await verifySignupCodeAction(undefined, formData({ code: "000000" })),
    ).toEqual({ error: TOO_MANY_REQUESTS });
  });

  test("재전송: 쿠키 이메일로 다시 발급하고 인증 화면 유지", async () => {
    vi.mocked(getSignupCookie).mockResolvedValue({
      email: "c@x.com",
      nonce: "n-c",
      expiresAt: "2099-01-01T00:00:00.000Z",
    });
    vi.mocked(issueSignupCode).mockClear();
    vi.mocked(setSignupCookie).mockClear();
    await expect(resendSignupCode()).rejects.toThrow(
      "NEXT_REDIRECT /signup/verify?resent=1",
    );
    expect(issueSignupCode).toHaveBeenCalledWith("c@x.com");
    // 신청 번호를 잃지 않는다(잃으면 재전송한 뒤 인증할 수 없음)
    expect(setSignupCookie).toHaveBeenCalledWith({
      email: "c@x.com",
      nonce: "n-c",
      expiresAt: "2099-01-01T00:00:00.000Z",
    });
  });
});

describe("인증을 마친 뒤", () => {
  test("다시 제출해도 재확인·중복 알림 없이 완료", async () => {
    const { notifyAdminSignup } = await import("@/lib/notifications");
    vi.mocked(notifyAdminSignup).mockClear();
    vi.mocked(verifySignupCode).mockClear();
    vi.mocked(getSignupCookie).mockResolvedValue({
      email: "a@x.com",
      expiresAt: "2099-01-01T00:00:00.000Z",
      verified: true,
    });
    expect(
      await verifySignupCodeAction(undefined, formData({ code: "123456" })),
    ).toEqual({ done: true });
    expect(verifySignupCode).not.toHaveBeenCalled();
    expect(notifyAdminSignup).not.toHaveBeenCalled();
  });
});
