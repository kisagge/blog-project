// @vitest-environment node
import { describe, expect, test } from "vitest";
import { adminCredentialFingerprint } from "@/lib/admin-credential";

const base = {
  SESSION_SECRET: "s".repeat(32),
  ADMIN_PASSWORD: "correct-horse-battery",
  ADMIN_TOTP_SECRET: "GEZDGNBVGY3TQOJQ",
};

describe("adminCredentialFingerprint", () => {
  test("같은 자격증명이면 같은 값, 비밀번호·TOTP 시크릿이 바뀌면 달라짐", () => {
    const f = adminCredentialFingerprint(base);
    expect(adminCredentialFingerprint({ ...base })).toBe(f);
    expect(
      adminCredentialFingerprint({
        ...base,
        ADMIN_PASSWORD: "new-password-123",
      }),
    ).not.toBe(f);
    expect(
      adminCredentialFingerprint({ ...base, ADMIN_TOTP_SECRET: "" }),
    ).not.toBe(f);
  });

  test("SESSION_SECRET으로 키를 건 HMAC — 토큰에 실려도 비밀번호를 추측해 맞춰 볼 수 없게", () => {
    const f = adminCredentialFingerprint(base);
    expect(f).not.toContain(base.ADMIN_PASSWORD);
    expect(f).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(
      adminCredentialFingerprint({ ...base, SESSION_SECRET: "t".repeat(32) }),
    ).not.toBe(f);
  });
});
