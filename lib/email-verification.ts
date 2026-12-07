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

// 코드 확인. 맞으면 그 이메일의 미인증 신청에 인증 시각을 기록하고 코드 삭제, 닉네임 반환(관리자 알림용).
export async function verifySignupCode(
  email: string,
  code: string,
): Promise<ValueResult<{ nickname: string }>> {
  const normalized = normalizeEmail(email);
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
  const user = await prisma.user.findFirst({
    where: { email: normalized, status: "pending", emailVerifiedAt: null },
    select: { id: true, nickname: true },
  });
  if (!user)
    return { ok: false, error: "인증할 가입 신청을 찾을 수 없습니다." };
  await prisma.user.update({
    where: { id: user.id },
    data: { emailVerifiedAt: new Date() },
  });
  await prisma.emailVerificationCode.deleteMany({
    where: { email: normalized },
  });
  return { ok: true, value: { nickname: user.nickname } };
}
