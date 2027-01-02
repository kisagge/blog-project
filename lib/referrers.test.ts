// 유입 경로 통계 — 다른 사이트에서 들어온 그날 첫 방문을 출처 도메인·하루 단위로만 센다(주소·개인 정보 없음).
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";

let cleanup: () => Promise<void>;
let r: typeof import("@/lib/referrers");

beforeAll(async () => {
  const db = await setupTestDb();
  cleanup = db.cleanup;
  r = await import("@/lib/referrers");
});
afterAll(async () => {
  await cleanup();
});

describe("출처 도메인 정리", () => {
  test("소문자·www 떼기, 도메인 꼴이 아니면 버림", () => {
    expect(r.normalizeRefHost("WWW.Google.com")).toBe("google.com");
    expect(r.normalizeRefHost("news.ycombinator.com")).toBe(
      "news.ycombinator.com",
    );
    expect(r.normalizeRefHost("com.google.android.gm")).toBe(
      "com.google.android.gm",
    ); // 앱(android-app://)
    for (const bad of [
      "",
      "localhost",
      "not a host",
      "a".repeat(254) + ".com",
      "javascript:alert(1)",
      "1.2.3.4",
    ])
      expect(r.normalizeRefHost(bad)).toBeNull();
    expect(r.normalizeRefHost(undefined)).toBeNull();
  });
});

describe("기록·상위 출처", () => {
  test("하루·도메인별로 더하고, 기간 안 상위 순(같으면 이름 순)", async () => {
    await r.recordReferrer("google.com", "2027-01-01");
    await r.recordReferrer("google.com", "2027-01-01");
    await r.recordReferrer("google.com", "2027-01-02");
    await r.recordReferrer("t.co", "2027-01-02");
    await r.recordReferrer("bing.com", "2027-01-02");
    await r.recordReferrer("old.example", "2026-10-01"); // 기간 밖
    expect(await r.topReferrers("2026-12-04", "2027-01-02")).toEqual([
      { host: "google.com", visits: 3 },
      { host: "bing.com", visits: 1 },
      { host: "t.co", visits: 1 },
    ]);
  });
});
