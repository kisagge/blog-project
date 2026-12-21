// @vitest-environment node
// 신뢰 기기 쿠키: 로그인에 성공한 기기를 기억해, 남이 틀린 시도로 한도(관리자 전체·회원 이메일당)를
// 채워도 그 기기에선 계속 로그인할 수 있게 한다. 한도 우회만 — 로그인 자체를 허용하지는 않는다.
import { beforeEach, describe, expect, test, vi } from "vitest";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (n: string) => (jar.has(n) ? { value: jar.get(n)! } : undefined),
    set: (n: string, v: string) => void jar.set(n, v),
  }),
}));

import {
  adminDevice,
  emailDevice,
  isTrustedDevice,
  rememberDevice,
} from "@/lib/trusted-device";
import { signJwt } from "@/lib/jwt";

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "test-secret-0123456789abcdef0123456789");
  jar.clear();
});

describe("trusted-device", () => {
  test("기억한 대상만 신뢰, 이메일은 대소문자·공백 무시", async () => {
    expect(await isTrustedDevice(adminDevice(0, "fingerprint-abc"))).toBe(
      false,
    );
    await rememberDevice(emailDevice(" Kim@Example.com ", 0));
    expect(await isTrustedDevice(emailDevice("kim@example.com", 0))).toBe(true);
    expect(await isTrustedDevice(emailDevice("lee@example.com", 0))).toBe(
      false,
    );
    expect(await isTrustedDevice(adminDevice(0, "fingerprint-abc"))).toBe(
      false,
    );
  });

  test("쿠키에 이메일 원문은 담지 않음", async () => {
    await rememberDevice(emailDevice("secret-user@example.com", 0));
    const payload = JSON.parse(
      Buffer.from(jar.get("td")!.split(".")[1], "base64url").toString(),
    );
    expect(JSON.stringify(payload)).not.toContain("secret-user");
  });

  test("여러 계정을 기억하되 최근 5개까지", async () => {
    for (let i = 0; i < 7; i++)
      await rememberDevice(emailDevice(`u${i}@x.com`, 0));
    expect(await isTrustedDevice(emailDevice("u0@x.com", 0))).toBe(false);
    expect(await isTrustedDevice(emailDevice("u6@x.com", 0))).toBe(true);
    expect(await isTrustedDevice(emailDevice("u2@x.com", 0))).toBe(true);
  });

  test("위조·다른 종류의 토큰(세션 등)은 신뢰하지 않음", async () => {
    jar.set("td", "garbage");
    expect(await isTrustedDevice(adminDevice(0, "fingerprint-abc"))).toBe(
      false,
    );
    jar.set(
      "td",
      await signJwt({ subs: [adminDevice(0, "fingerprint-abc")] }, 60),
    ); // typ 없음
    expect(await isTrustedDevice(adminDevice(0, "fingerprint-abc"))).toBe(
      false,
    );
  });
});
