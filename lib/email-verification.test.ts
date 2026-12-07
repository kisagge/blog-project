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

// 메일 발송은 가로채 코드를 꺼낸다.
const { sendSignupVerificationCode } = vi.hoisted(() => ({
  sendSignupVerificationCode: vi.fn(
    async (_email: string, _code: string) => {},
  ),
}));
vi.mock("@/lib/mailer", () => ({ sendSignupVerificationCode }));

type M = typeof import("@/lib/email-verification");
type Prisma = (typeof import("@/lib/prisma"))["prisma"];
let m: M;
let prisma: Prisma;
let cleanup: () => Promise<void>;

beforeAll(async () => {
  const db = await setupTestDb();
  cleanup = db.cleanup;
  prisma = db.prisma as Prisma;
  m = await import("@/lib/email-verification");
});
afterAll(async () => {
  await cleanup();
});
beforeEach(() => sendSignupVerificationCode.mockClear());

const lastCode = () => sendSignupVerificationCode.mock.calls.at(-1)![1];
async function pendingUser(email: string) {
  return prisma.user.create({
    data: {
      email,
      nickname: email.split("@")[0],
      passwordHash: "-",
      status: "pending",
    },
  });
}

describe("emailVerificationEnabled", () => {
  test("SMTP가 설정돼야 켜짐(미설정이면 인증 없이 기존 흐름 — 메일을 못 보내면 가입이 막히므로)", () => {
    expect(m.emailVerificationEnabled({})).toBe(false);
    expect(m.emailVerificationEnabled({ SMTP_HOST: "smtp.x" })).toBe(true);
  });
});

describe("issueSignupCode / verifySignupCode", () => {
  test("발급 → 메일로 6자리 → 맞으면 인증 시각 기록, 코드 삭제, 닉네임 반환", async () => {
    const u = await pendingUser("ok@v.test");
    const { expiresAt } = await m.issueSignupCode("OK@v.test");
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(sendSignupVerificationCode).toHaveBeenCalledWith(
      "ok@v.test",
      expect.stringMatching(/^\d{6}$/),
    );
    expect(await m.verifySignupCode("ok@v.test", lastCode())).toEqual({
      ok: true,
      value: { nickname: "ok" },
    });
    const row = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(row.emailVerifiedAt).not.toBeNull();
    expect(
      await prisma.emailVerificationCode.count({
        where: { email: "ok@v.test" },
      }),
    ).toBe(0);
  });

  test("틀린 코드 → 오류, 5회 넘으면 막힘(병렬 대입도 상한)", async () => {
    await pendingUser("brute@v.test");
    await m.issueSignupCode("brute@v.test");
    const right = lastCode();
    const wrong = right === "000000" ? "111111" : "000000";
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        m.verifySignupCode("brute@v.test", wrong),
      ),
    );
    expect(results.every((r) => !r.ok)).toBe(true);
    const rec = await prisma.emailVerificationCode.findFirstOrThrow({
      where: { email: "brute@v.test" },
    });
    expect(rec.attempts).toBeLessThanOrEqual(5);
    expect((await m.verifySignupCode("brute@v.test", right)).ok).toBe(false); // 상한 이후엔 맞아도 실패
  });

  test("재발급은 60초 쿨다운(메일 폭탄 방지) — 같은 코드·만료 유지", async () => {
    await pendingUser("cool@v.test");
    const first = await m.issueSignupCode("cool@v.test");
    const again = await m.issueSignupCode("cool@v.test");
    expect(sendSignupVerificationCode).toHaveBeenCalledTimes(1);
    expect(again.expiresAt.getTime()).toBe(first.expiresAt.getTime());
  });

  test("만료 코드·코드 없음·신청 없음은 실패", async () => {
    await pendingUser("exp@v.test");
    await m.issueSignupCode("exp@v.test");
    await prisma.emailVerificationCode.updateMany({
      where: { email: "exp@v.test" },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await m.verifySignupCode("exp@v.test", lastCode())).ok).toBe(false);
    expect((await m.verifySignupCode("none@v.test", "123456")).ok).toBe(false);
  });
});
