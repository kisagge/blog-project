// @vitest-environment node
// 신뢰 기기 쿠키는 로그인 당시 세션 버전에 묶인다 — 비밀번호 변경·다른 기기 로그아웃·차단(버전 +1) 뒤엔
// 그 쿠키로 계정 한도를 건너뛸 수 없다(예전엔 180일 동안 그대로 유효).
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import { setupTestDb } from "@/lib/test-db";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (n: string) => (jar.has(n) ? { value: jar.get(n)! } : undefined),
    set: (n: string, v: string) => void jar.set(n, v),
  }),
}));

type Prisma = (typeof import("@/lib/prisma"))["prisma"];
let prisma: Prisma;
let cleanup: () => Promise<void>;
let td: typeof import("@/lib/trusted-device");

beforeAll(async () => {
  vi.stubEnv("SESSION_SECRET", "test-secret-0123456789abcdef0123456789");
  vi.stubEnv("ADMIN_PASSWORD", "correct-horse");
  const db = await setupTestDb();
  prisma = db.prisma as Prisma;
  cleanup = db.cleanup;
  td = await import("@/lib/trusted-device");
});
afterAll(async () => {
  await cleanup();
});
beforeEach(() => jar.clear());

describe("신뢰 기기 — 세션 버전", () => {
  test("회원: 로그인 때 기억한 기기는 신뢰, 세션 버전이 오르면(비번 변경 등) 더는 신뢰하지 않음", async () => {
    const u = await prisma.user.create({
      data: {
        email: "tdv@x.com",
        nickname: "버전",
        passwordHash: "-",
        status: "approved",
      },
    });
    await td.rememberDevice(td.emailDevice("tdv@x.com", u.sessionVersion));
    expect(await td.isTrustedDevice(await td.memberDevice("TDV@x.com"))).toBe(
      true,
    );
    await prisma.user.update({
      where: { id: u.id },
      data: { sessionVersion: { increment: 1 } },
    });
    expect(await td.isTrustedDevice(await td.memberDevice("tdv@x.com"))).toBe(
      false,
    );
  });

  test("관리자: 모든 기기 로그아웃(버전 +1)·비밀번호 교체(자격증명 지문) 뒤엔 신뢰하지 않음", async () => {
    const { ensureAdminUser, bumpAdminSessionVersion } =
      await import("@/lib/admin-user");
    await ensureAdminUser();
    await td.rememberDevice(await td.currentAdminDevice());
    expect(await td.isTrustedDevice(await td.currentAdminDevice())).toBe(true);
    await bumpAdminSessionVersion();
    expect(await td.isTrustedDevice(await td.currentAdminDevice())).toBe(false);
    await td.rememberDevice(await td.currentAdminDevice());
    vi.stubEnv("ADMIN_PASSWORD", "new-password-xyz");
    expect(await td.isTrustedDevice(await td.currentAdminDevice())).toBe(false);
    vi.stubEnv("ADMIN_PASSWORD", "correct-horse");
  });
});
