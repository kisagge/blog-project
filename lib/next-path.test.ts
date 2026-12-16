// 로그인 뒤 돌아갈 경로: 사이트 안의 경로만(외부로 보내는 오픈 리다이렉트 방지), 로그인·가입 화면은 제외(반복 방지).
import { describe, expect, test } from "vitest";
import { safeNextPath, signinHref } from "@/lib/next-path";

describe("safeNextPath", () => {
  test.each([
    ["/feed/hello", "/feed/hello"],
    ["/feed/hello?c=abc#comments", "/feed/hello?c=abc#comments"],
    ["/u/123/followers", "/u/123/followers"],
    ["/feed/%ED%95%9C%EA%B8%80", "/feed/%ED%95%9C%EA%B8%80"],
  ])("사이트 안 경로 %s → 그대로", (raw, want) => {
    expect(safeNextPath(raw)).toBe(want);
  });

  test.each([
    "//evil.example/x", // 프로토콜 상대 주소
    // 입력은 /로 시작하지만 정규화(., .., %2e 제거) 뒤 //evil.example이 되는 것(자동 보안 검토가 찾음)
    "/.//evil.example",
    "/%2e//evil.example",
    "/%2E%2E//evil.example",
    "/a/..//evil.example",
    "/\\evil.example", // 브라우저가 //로 해석
    "/feed\\..\\x",
    "https://evil.example",
    "javascript:alert(1)",
    "feed/hello", // 상대 경로
    "",
    "/feed/\nx",
    "/signin",
    "/signin?next=/feed",
    "/signup",
    "/login",
    "/forgot-password/verify",
    "/" + "a".repeat(600),
    undefined,
    123,
  ])("거부: %s", (raw) => {
    expect(safeNextPath(raw as unknown)).toBeNull();
  });
});

describe("signinHref", () => {
  test("돌아갈 경로를 붙이고, 못 쓰는 경로·홈이면 그냥 /signin", () => {
    expect(signinHref("/feed/a?c=1")).toBe(
      `/signin?next=${encodeURIComponent("/feed/a?c=1")}`,
    );
    expect(signinHref("/signin")).toBe("/signin");
    expect(signinHref("/")).toBe("/signin");
    expect(signinHref(undefined)).toBe("/signin");
  });
});
