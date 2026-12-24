import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/turnstile", () => ({ verifyTurnstile: vi.fn() }));
vi.mock("@/lib/client-ip", () => ({
  getClientIp: vi.fn(async () => "1.2.3.4"),
}));
vi.mock("@/lib/users", () => ({ authenticateMember: vi.fn() }));
vi.mock("@/lib/session", () => ({ createMemberSession: vi.fn() }));
const td = vi.hoisted(() => ({ trusted: false }));
vi.mock("@/lib/trusted-device", () => ({
  adminDevice: (sv: number) => `admin:${sv}`,
  currentAdminDevice: async () => "admin:now",
  emailDevice: (e: string, sv: number) => `e:${e.trim().toLowerCase()}:${sv}`,
  memberDevice: async (e: string) => `e:${e.trim().toLowerCase()}:now`,
  isTrustedDevice: vi.fn(async () => td.trusted),
  rememberDevice: vi.fn(async () => {}),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    const e = new Error("NEXT_REDIRECT") as Error & { url?: string };
    e.url = url;
    throw e;
  }),
}));

import { signin } from "@/app/signin/actions";
import { verifyTurnstile } from "@/lib/turnstile";
import { authenticateMember } from "@/lib/users";
import { createMemberSession } from "@/lib/session";
import { getClientIp } from "@/lib/client-ip";
import { ACTION_LIMITS, TOO_MANY_REQUESTS } from "@/lib/rate-limit";
import { redirect } from "next/navigation";
import { formData } from "@/test/helpers";
import { rememberDevice } from "@/lib/trusted-device";

const vt = vi.mocked(verifyTurnstile);
const am = vi.mocked(authenticateMember);
const cms = vi.mocked(createMemberSession);
const gci = vi.mocked(getClientIp);
const rd = vi.mocked(redirect);

beforeEach(() => {
  vt.mockReset();
  am.mockReset();
  cms.mockReset();
  gci.mockReset();
  gci.mockResolvedValue("1.2.3.4");
  rd.mockClear();
});

describe("signin action", () => {
  test("turnstile 실패 → error, 인증·redirect 미호출", async () => {
    vt.mockResolvedValue(false);
    expect(
      await signin(undefined, formData({ email: "a@x.com", password: "x" })),
    ).toEqual({
      error: "사람 확인에 실패했습니다. 다시 시도해 주세요.",
    });
    expect(am).not.toHaveBeenCalled();
    expect(rd).not.toHaveBeenCalled();
  });

  test("인증 실패 → error, 세션 미생성", async () => {
    vt.mockResolvedValue(true);
    am.mockResolvedValue({
      ok: false,
      error: "이메일 또는 비밀번호가 올바르지 않습니다.",
    });
    expect(
      await signin(undefined, formData({ email: "a@x.com", password: "x" })),
    ).toEqual({
      error: "이메일 또는 비밀번호가 올바르지 않습니다.",
      email: "a@x.com", // 다시 입력하지 않게(비밀번호는 돌려주지 않음)
    });
    expect(cms).not.toHaveBeenCalled();
  });

  test("성공 → createMemberSession(id,nick,sv) + redirect('/')", async () => {
    vt.mockResolvedValue(true);
    am.mockResolvedValue({
      ok: true,
      user: { id: "u1", nickname: "닉", sessionVersion: 4 },
    });
    await expect(
      signin(undefined, formData({ email: "a@x.com", password: "x" })),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(cms).toHaveBeenCalledWith("u1", "닉", 4);
    expect(rd).toHaveBeenCalledWith("/");
  });

  test("레이트리밋: IP당 한도 초과 시 turnstile 전에 차단", async () => {
    gci.mockResolvedValue("rl-signin"); // 고유 IP로 격리
    vt.mockResolvedValue(false); // 한도 내 호출은 turnstile 에러
    const { limit } = ACTION_LIMITS.signin;
    for (let i = 0; i < limit; i++) {
      const r = await signin(
        undefined,
        formData({ email: "a@x.com", password: "x" }),
      );
      expect(r?.error).not.toBe(TOO_MANY_REQUESTS); // 게이트 통과
    }
    expect(
      await signin(undefined, formData({ email: "a@x.com", password: "x" })),
    ).toEqual({
      error: TOO_MANY_REQUESTS,
    });
  });
});

describe("회원 로그인 — 이메일당 한도(IP를 바꿔 가며 한 계정 비밀번호 대입 방지)", () => {
  test("같은 이메일은 IP가 달라도 한도까지만 인증 시도", async () => {
    vt.mockResolvedValue(true);
    am.mockResolvedValue({ ok: false, error: "x" });
    const { limit } = ACTION_LIMITS.signinEmail;
    for (let i = 0; i < limit; i++) {
      gci.mockResolvedValue(`9.9.${i}.1`);
      await signin(
        undefined,
        formData({ email: "Target@X.com ", password: "x" }),
      );
    }
    gci.mockResolvedValue("9.9.250.1");
    expect(
      await signin(
        undefined,
        formData({ email: "target@x.com", password: "x" }),
      ),
    ).toEqual({ error: TOO_MANY_REQUESTS });
    expect(am).toHaveBeenCalledTimes(limit);
  });
});

describe("회원 로그인 — 남이 이메일 한도를 채워도 잠기지 않게", () => {
  const fail = {
    ok: false as const,
    error: "이메일 또는 비밀번호가 올바르지 않습니다.",
  };
  const ok = {
    ok: true as const,
    user: { id: "u1", nickname: "닉", sessionVersion: 0 },
  };
  beforeEach(() => vt.mockResolvedValue(true));

  test("남이 틀린 시도로 이메일 한도를 채우면: 처음 보는 기기는 차단, 전에 로그인한 기기는 로그인 + 기억", async () => {
    const email = "victim-lock@x.com";
    am.mockResolvedValue(fail as never);
    for (let i = 0; i < ACTION_LIMITS.signinEmail.limit; i++) {
      gci.mockResolvedValue(`9.9.${i}.1`);
      await signin(undefined, formData({ email, password: "wrong" }));
    }
    am.mockResolvedValue(ok as never);
    gci.mockResolvedValue("9.9.200.1");
    expect(
      await signin(undefined, formData({ email, password: "right" })),
    ).toEqual({ error: TOO_MANY_REQUESTS });
    td.trusted = true;
    gci.mockResolvedValue("9.9.201.1");
    await expect(
      signin(undefined, formData({ email, password: "right" })),
    ).rejects.toThrow("NEXT_REDIRECT");
    // 로그인한 계정의 지금 세션 버전에 묶어 기억
    expect(rememberDevice).toHaveBeenCalledWith(`e:${email}:0`);
    td.trusted = false;
  });

  test("맞는 로그인은 이메일 한도에 세지 않음", async () => {
    const email = "often@x.com";
    am.mockResolvedValue(ok as never);
    for (let i = 0; i < ACTION_LIMITS.signinEmail.limit + 2; i++) {
      gci.mockResolvedValue(`10.0.${i}.1`);
      await expect(
        signin(undefined, formData({ email, password: "right" })),
      ).rejects.toThrow("NEXT_REDIRECT");
    }
    expect(cms).toHaveBeenCalledTimes(ACTION_LIMITS.signinEmail.limit + 2);
  });
});

describe("로그인 뒤 돌아갈 곳", () => {
  test("폼에 담긴 사이트 안 경로로, 바깥 주소·없으면 홈으로", async () => {
    vt.mockResolvedValue(true);
    am.mockResolvedValue({
      ok: true,
      user: { id: "u1", nickname: "닉", sessionVersion: 0 },
    } as never);
    for (const [next, want] of [
      ["/feed/hello?c=1", "/feed/hello?c=1"],
      ["//evil.example", "/"],
      ["", "/"],
    ]) {
      gci.mockResolvedValue(`next-${want}-${next.length}`);
      await expect(
        signin(
          undefined,
          formData({ email: `n${next.length}@x.com`, password: "p", next }),
        ),
      ).rejects.toMatchObject({ url: want });
    }
  });
});
