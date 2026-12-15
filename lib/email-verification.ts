import "server-only";
import { randomInt } from "crypto";
import { prisma } from "@/lib/prisma";
import { hashPassword, verifyPassword } from "@/lib/password";
import { sendSignupVerificationCode } from "@/lib/mailer";
import { normalizeEmail } from "@/lib/email";
import type { ValueResult } from "@/lib/result";
import {
  SIGNUP_CODE_TTL_MS,
  SIGNUP_RESEND_COOLDOWN_MS,
} from "@/lib/signup-policy";

// 가입 이메일 인증: 신청 후 그 이메일로 보낸 6자리 코드를 입력해야 신청이 관리자에게 넘어간다.
// 남의 이메일로 신청을 선점하거나(진짜 주인 가입 방해) 거절된 신청을 남이 재신청해 덮어쓰는 것을 막는다.
const MAX_ATTEMPTS = 5;

// 메일을 보낼 수 없으면(SMTP 미설정) 인증을 요구하지 않는다 — 요구하면 가입이 아예 막힌다(Turnstile과 같은 원칙).
export function emailVerificationEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return !!env.SMTP_HOST;
}

function generateCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

// 코드 발급·발송. 쿨다운 안이면 새 코드 없이 기존 만료 시각(타이머 유지).
export async function issueSignupCode(
  email: string,
): Promise<{ expiresAt: Date }> {
  const normalized = normalizeEmail(email);
  const recent = await prisma.emailVerificationCode.findFirst({
    where: { email: normalized },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, expiresAt: true },
  });
  if (
    recent &&
    Date.now() - recent.createdAt.getTime() < SIGNUP_RESEND_COOLDOWN_MS
  )
    return { expiresAt: recent.expiresAt };
  const code = generateCode();
  const expiresAt = new Date(Date.now() + SIGNUP_CODE_TTL_MS);
  await prisma.emailVerificationCode.deleteMany({
    where: { email: normalized },
  });
  await prisma.emailVerificationCode.create({
    data: { email: normalized, codeHash: await hashPassword(code), expiresAt },
  });
  // 발송 실패(바운스·스로틀 등)는 흡수 — 화면은 재전송으로 다시 시도할 수 있다.
  try {
    await sendSignupVerificationCode(normalized, code);
  } catch (e) {
    console.error("[signup-verify] 코드 메일 발송 실패:", e);
  }
  return { expiresAt };
}

export const SIGNUP_CHANGED_MESSAGE =
  "같은 이메일로 가입 신청이 다시 접수되어 이 신청은 인증할 수 없습니다. 처음부터 다시 신청해 주세요.";

// 코드 확인. 맞으면 그 이메일의 미인증 신청에 인증 시각을 기록하고 코드 삭제, 닉네임 반환(관리자 알림용).
// nonce: 가입 쿠키의 신청 번호 — 신청 행의 번호와 같아야 한다. 같은 이메일로 남이 다시 신청(덮어쓰기)하면
// 번호가 바뀌어, 진짜 주인이 받은 코드를 넣어도 남의 비밀번호가 든 신청이 인증되지 않는다.
// (번호 없는 신청·쿠키는 도입 전에 시작된 것 — 둘 다 없을 때만 통과.)
export async function verifySignupCode(
  email: string,
  code: string,
  nonce?: string,
): Promise<ValueResult<{ nickname: string }>> {
  const normalized = normalizeEmail(email);
  const user = await prisma.user.findFirst({
    where: { email: normalized, status: "pending", emailVerifiedAt: null },
    select: { id: true, nickname: true, signupNonce: true },
  });
  if (!user)
    return { ok: false, error: "인증할 가입 신청을 찾을 수 없습니다." };
  // 번호가 다르면 코드 시도 횟수도 쓰지 않는다(남의 시도로 주인이 막히지 않게).
  if ((user.signupNonce ?? undefined) !== (nonce ?? undefined))
    return { ok: false, error: SIGNUP_CHANGED_MESSAGE };
  const rec = await prisma.emailVerificationCode.findFirst({
    where: { email: normalized },
    orderBy: { createdAt: "desc" },
  });
  if (!rec) return { ok: false, error: "코드를 먼저 요청해 주세요." };
  if (rec.expiresAt < new Date())
    return { ok: false, error: "코드가 만료되었습니다. 재전송해 주세요." };
  // 시도 1회를 검증 "전에" 조건부 증가로 선점 — 병렬 대입이 상한을 넘지 못하게(재설정 코드와 같은 방식).
  const claimed = await prisma.emailVerificationCode.updateMany({
    where: { id: rec.id, attempts: { lt: MAX_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  });
  if (claimed.count === 0)
    return { ok: false, error: "시도 횟수를 초과했습니다. 재전송해 주세요." };
  if (!(await verifyPassword(code, rec.codeHash)))
    return { ok: false, error: "코드가 일치하지 않습니다." };
  // 확인한 그 신청일 때만 기록 — 확인과 기록 사이에 덮어쓰이면(번호가 바뀜) 0행.
  const marked = await prisma.user.updateMany({
    where: {
      id: user.id,
      emailVerifiedAt: null,
      signupNonce: user.signupNonce,
    },
    data: { emailVerifiedAt: new Date(), signupNonce: null },
  });
  if (marked.count === 0) return { ok: false, error: SIGNUP_CHANGED_MESSAGE };
  await prisma.emailVerificationCode.deleteMany({
    where: { email: normalized },
  });
  return { ok: true, value: { nickname: user.nickname } };
}
