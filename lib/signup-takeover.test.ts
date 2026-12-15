// 가입 신청 가로채기 방지: 인증 전 신청은 같은 이메일로 다시 신청하면 덮어쓰이는데(남의 이메일 선점 무력화),
// 예전엔 코드 확인이 "그 이메일의 미인증 신청"이면 누가 쓴 것이든 인증했다 — 공격자가 피해자 신청 직후
// 같은 이메일로 다시 신청해 비밀번호를 바꿔 두면, 피해자가 자기 메일의 코드를 넣는 순간 공격자의
// 비밀번호가 든 신청이 인증됐다(승인되면 피해자 이메일로 공격자가 로그인).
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

const { sendSignupVerificationCode } = vi.hoisted(() => ({
  sendSignupVerificationCode: vi.fn(
    async (_email: string, _code: string) => {},
  ),
}));
vi.mock("@/lib/mailer", () => ({ sendSignupVerificationCode }));

type Prisma = (typeof import("@/lib/prisma"))["prisma"];
let prisma: Prisma;
let cleanup: () => Promise<void>;
let users: typeof import("@/lib/users");
let ev: typeof import("@/lib/email-verification");
let pw: typeof import("@/lib/password");

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma as Prisma;
  cleanup = db.cleanup;
  users = await import("@/lib/users");
  ev = await import("@/lib/email-verification");
  pw = await import("@/lib/password");
});
afterAll(async () => {
  await cleanup();
});
beforeEach(() => sendSignupVerificationCode.mockClear());

const lastCode = () => sendSignupVerificationCode.mock.calls.at(-1)![1];

async function apply(email: string, nickname: string, password: string) {
  const res = await users.createPendingUser(
    { email, nickname, password },
    { verify: true },
  );
  if (!res.ok) throw new Error(res.error);
  await ev.issueSignupCode(email);
  return { nonce: res.value.signupNonce, code: lastCode() };
}

const row = (email: string) =>
  prisma.user.findUniqueOrThrow({ where: { email } });

describe("가입 신청 가로채기", () => {
  test("공격자가 같은 이메일로 다시 신청해도, 피해자가 넣은 코드로 공격자 신청이 인증되지 않음", async () => {
    const email = "victim@take.test";
    const victim = await apply(email, "피해자", "victim-pass-123");
    expect(victim.nonce).toEqual(expect.any(String));

    // 쿨다운(60초) 안이어도 덮어쓰면 옛 코드는 지우고 새 코드를 보낸다(옛 코드로는 인증 불가)
    const attacker = await apply(email, "공격자", "attacker-pass-123");
    expect(attacker.nonce).not.toBe(victim.nonce);
    expect(sendSignupVerificationCode).toHaveBeenCalledTimes(2);

    // 피해자가 받은 두 코드 어느 쪽을 넣어도(자기 쿠키의 신청 번호로) 인증되지 않는다
    for (const code of [victim.code, attacker.code]) {
      const r = await ev.verifySignupCode(email, code, victim.nonce);
      expect(r.ok).toBe(false);
    }
    expect((await row(email)).emailVerifiedAt).toBeNull();

    // 피해자가 다시 신청하면 자기 비밀번호로 인증까지 끝난다
    const again = await apply(email, "피해자", "victim-pass-123");
    expect(await ev.verifySignupCode(email, again.code, again.nonce)).toEqual({
      ok: true,
      value: { nickname: "피해자" },
    });
    const done = await row(email);
    expect(done.emailVerifiedAt).not.toBeNull();
    expect(done.signupNonce).toBeNull();
    expect(await pw.verifyPassword("victim-pass-123", done.passwordHash)).toBe(
      true,
    );
  });

  test("신청 번호가 다르면 코드 시도 횟수도 쓰지 않는다(피해자가 막히지 않게)", async () => {
    const email = "attempts@take.test";
    const mine = await apply(email, "시도", "attempt-pass-123");
    for (let i = 0; i < 10; i++)
      await ev.verifySignupCode(email, "000000", "다른-신청-번호");
    expect((await ev.verifySignupCode(email, mine.code, mine.nonce)).ok).toBe(
      true,
    );
  });

  test("확인 도중 덮어쓰이면(확인과 기록 사이) 인증되지 않음", async () => {
    const email = "race@take.test";
    const v = await apply(email, "경합", "race-pass-1234");
    const [r] = await Promise.all([
      ev.verifySignupCode(email, v.code, v.nonce),
      users.createPendingUser(
        { email, nickname: "끼어듦", password: "race-attacker-1" },
        { verify: true },
      ),
    ]);
    const after = await row(email);
    // 둘 중 하나: 확인이 먼저 끝났으면 피해자 비밀번호로 인증, 아니면 인증 안 됨 — 공격자 비밀번호로 인증은 절대 없음
    if (after.emailVerifiedAt)
      expect(
        await pw.verifyPassword("race-pass-1234", after.passwordHash),
      ).toBe(true);
    else expect(r.ok).toBe(false);
  });

  test("배포 전에 시작된 신청(신청 번호 없음)은 번호 없는 쿠키로 그대로 인증", async () => {
    const email = "legacy@take.test";
    await prisma.user.create({
      data: {
        email,
        nickname: "예전신청",
        passwordHash: "-",
        status: "pending",
      },
    });
    await ev.issueSignupCode(email);
    expect((await ev.verifySignupCode(email, lastCode())).ok).toBe(true);
  });
});
