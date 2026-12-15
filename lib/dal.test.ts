// @vitest-environment node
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
import { encrypt } from "@/lib/jwt";
import { adminCredentialFingerprint } from "@/lib/admin-credential";

// 세션 쿠키를 모듈 레벨 가변 토큰으로 모킹(시나리오마다 교체).
let token: string | undefined;
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) =>
      k === "session" && token ? { value: token } : undefined,
  }),
}));

// redirect는 NEXT_REDIRECT throw로 흉내.
const redirectMock = vi.fn((url: string) => {
  const e = new Error("NEXT_REDIRECT") as Error & {
    digest?: string;
    url?: string;
  };
  e.digest = "NEXT_REDIRECT";
  e.url = url;
  throw e;
});
vi.mock("next/navigation", () => ({ redirect: redirectMock }));

type Dal = typeof import("@/lib/dal");
type Prisma = (typeof import("@/lib/prisma"))["prisma"];
let prisma: Prisma;
let cleanup: () => Promise<void>;
let approvedId: string;
let pendingId: string;

const exp = "2099-01-01T00:00:00.000Z";

// 관리자 시스템 계정의 현재 세션 버전(없으면 만들어서).
async function adminVersion(): Promise<number> {
  const { ensureAdminUser } = await import("@/lib/admin-user");
  return (await ensureAdminUser()).sessionVersion;
}

// React cache()가 무인자 함수를 메모이즈할 수 있어, 세션 상태 시나리오마다 dal을 새로 import.
async function freshDal(): Promise<Dal> {
  vi.resetModules();
  return import("@/lib/dal");
}

beforeAll(async () => {
  const db = await setupTestDb();
  cleanup = db.cleanup;
  prisma = db.prisma as Prisma;
  const a = await prisma.user.create({
    data: {
      email: "ap@x.com",
      nickname: "승인",
      passwordHash: "-",
      status: "approved",
    },
  });
  const p = await prisma.user.create({
    data: {
      email: "pe@x.com",
      nickname: "대기",
      passwordHash: "-",
      status: "pending",
    },
  });
  approvedId = a.id;
  pendingId = p.id;
});
afterAll(async () => {
  await cleanup();
});
beforeEach(() => {
  token = undefined;
  redirectMock.mockClear();
});

describe("dal", () => {
  test("anon(쿠키 없음): role anon, getMemberSession null, isBlockedMember false", async () => {
    const dal = await freshDal();
    expect(await dal.getViewerRole()).toBe("anon");
    expect(await dal.getMemberSession()).toBeNull();
    expect(await dal.isBlockedMember()).toBe(false);
  });

  test("승인 member: role member, getMemberSession 세션, isBlockedMember false", async () => {
    token = await encrypt({
      role: "member",
      userId: approvedId,
      nickname: "승인",
      expiresAt: exp,
    });
    const dal = await freshDal();
    expect(await dal.getViewerRole()).toBe("member");
    expect(await dal.getMemberSession()).toMatchObject({
      role: "member",
      userId: approvedId,
    });
    expect(await dal.isBlockedMember()).toBe(false);
  });

  test("닉네임은 토큰이 아니라 DB 값(다른 기기에서 바꾼 닉네임·정리 전 닉네임이 알림·실시간 댓글에 남지 않게)", async () => {
    token = await encrypt({
      role: "member",
      userId: approvedId,
      nickname: "토큰에 남은 옛닉",
      expiresAt: exp,
    });
    const dal = await freshDal();
    expect((await dal.getMemberSession())?.nickname).toBe("승인");
    expect(
      (await dal.getSession())?.role === "member" && (await dal.getSession()),
    ).toMatchObject({ nickname: "승인" });
  });

  test("미승인(차단) member: getMemberSession null, isBlockedMember true", async () => {
    token = await encrypt({
      role: "member",
      userId: pendingId,
      nickname: "대기",
      expiresAt: exp,
    });
    const dal = await freshDal();
    expect(await dal.getMemberSession()).toBeNull();
    expect(await dal.isBlockedMember()).toBe(true);
  });

  test("세션 버전 불일치(비번 재설정·차단 후 옛 토큰): 비로그인 취급", async () => {
    await prisma.user.update({
      where: { id: approvedId },
      data: { sessionVersion: 3 },
    });
    token = await encrypt({
      role: "member",
      userId: approvedId,
      nickname: "승인",
      sv: 2,
      expiresAt: exp,
    });
    let dal = await freshDal();
    expect(await dal.getSession()).toBeUndefined();
    expect(await dal.getViewerRole()).toBe("anon");
    expect(await dal.getMemberSession()).toBeNull();
    // 같은 버전의 새 토큰은 유효
    token = await encrypt({
      role: "member",
      userId: approvedId,
      nickname: "승인",
      sv: 3,
      expiresAt: exp,
    });
    dal = await freshDal();
    expect(await dal.getViewerRole()).toBe("member");
    await prisma.user.update({
      where: { id: approvedId },
      data: { sessionVersion: 0 },
    });
  });

  test("sv 없는 옛 토큰은 버전 0으로 간주(배포 시 로그인 유지)", async () => {
    token = await encrypt({
      role: "member",
      userId: approvedId,
      nickname: "승인",
      expiresAt: exp,
    });
    const dal = await freshDal();
    expect(await dal.getViewerRole()).toBe("member");
  });

  test("차단 회원의 남은 토큰: 회원 공개 글 열람 권한 없음(anon)", async () => {
    const b = await prisma.user.create({
      data: {
        email: "blk-dal@x.com",
        nickname: "차단",
        passwordHash: "-",
        status: "blocked",
      },
    });
    token = await encrypt({
      role: "member",
      userId: b.id,
      nickname: "차단",
      expiresAt: exp,
    });
    const dal = await freshDal();
    expect(await dal.getViewerRole()).toBe("anon");
    expect(await dal.getMemberSession()).toBeNull();
    expect(await dal.isBlockedMember()).toBe(true);
  });

  test("삭제된 회원의 토큰은 무효", async () => {
    token = await encrypt({
      role: "member",
      userId: "no-such-user",
      nickname: "유령",
      expiresAt: exp,
    });
    const dal = await freshDal();
    expect(await dal.getSession()).toBeUndefined();
    expect(await dal.getViewerRole()).toBe("anon");
  });

  test("admin: role admin, verifySession 통과", async () => {
    vi.stubEnv("ADMIN_PASSWORD", "correct-horse");
    token = await encrypt({
      role: "admin",
      sv: await adminVersion(),
      kf: adminCredentialFingerprint(process.env),
      expiresAt: exp,
    });
    const dal = await freshDal();
    expect(await dal.getViewerRole()).toBe("admin");
    expect(await dal.verifySession()).toMatchObject({ role: "admin" });
    expect(redirectMock).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  test("admin: ADMIN_PASSWORD를 바꾸면 기존 관리자 세션 무효", async () => {
    vi.stubEnv("ADMIN_PASSWORD", "old-password");
    token = await encrypt({
      role: "admin",
      sv: await adminVersion(),
      kf: adminCredentialFingerprint(process.env),
      expiresAt: exp,
    });
    vi.stubEnv("ADMIN_PASSWORD", "new-password");
    const dal = await freshDal();
    expect(await dal.getViewerRole()).toBe("anon");
    await expect(dal.verifySession()).rejects.toThrow("NEXT_REDIRECT");
    vi.unstubAllEnvs();
  });

  test("admin: 지문 없는 옛 관리자 토큰은 무효(배포 후 1회 재로그인)", async () => {
    token = await encrypt({ role: "admin", expiresAt: exp });
    const dal = await freshDal();
    expect(await dal.getViewerRole()).toBe("anon");
  });

  test("admin: 모든 기기 로그아웃(버전 +1) 후 옛 관리자 토큰 무효", async () => {
    vi.stubEnv("ADMIN_PASSWORD", "correct-horse");
    token = await encrypt({
      role: "admin",
      sv: await adminVersion(),
      kf: adminCredentialFingerprint(process.env),
      expiresAt: exp,
    });
    const { bumpAdminSessionVersion } = await import("@/lib/admin-user");
    await bumpAdminSessionVersion();
    const dal = await freshDal();
    expect(await dal.getViewerRole()).toBe("anon");
    vi.unstubAllEnvs();
  });

  test("비admin: verifySession이 redirect('/login') throw", async () => {
    token = await encrypt({
      role: "member",
      userId: approvedId,
      nickname: "승인",
      expiresAt: exp,
    });
    const dal = await freshDal();
    await expect(dal.verifySession()).rejects.toThrow("NEXT_REDIRECT");
    expect(redirectMock).toHaveBeenCalledWith("/login");
  });
});
