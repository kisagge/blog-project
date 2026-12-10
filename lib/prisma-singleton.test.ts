// @vitest-environment node
// 운영 빌드는 lib/prisma를 계층(instrumentation·라우트 핸들러·페이지/서버 액션)마다 따로 평가한다.
// 개발에서만 globalThis에 고정하면 운영에선 클라이언트(=SQLite 연결)가 셋 생겨, 한 연결이 쓰기 잠금을
// 쥔 동안 다른 연결의 쓰기가 busy_timeout(5초) 동안 동기로 이벤트 루프를 멈춘다.
import { afterEach, describe, expect, test, vi } from "vitest";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const g = globalThis as unknown as { prisma?: unknown };
afterEach(() => vi.unstubAllEnvs());

describe("Prisma 클라이언트 단일화", () => {
  test("운영(NODE_ENV=production)에서도 모듈을 다시 평가하면 같은 클라이언트", async () => {
    const dir = mkdtempSync(join(tmpdir(), "prisma-one-"));
    const saved = g.prisma;
    delete g.prisma;
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", `file:${join(dir, "x.db")}`);
    try {
      vi.resetModules();
      const a = (await import("@/lib/prisma")).prisma;
      vi.resetModules(); // 다른 번들 계층이 같은 파일을 다시 평가하는 상황
      const b = (await import("@/lib/prisma")).prisma;
      expect(b).toBe(a);
      await a.$disconnect();
    } finally {
      g.prisma = saved;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
