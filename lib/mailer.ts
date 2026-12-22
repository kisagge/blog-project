import "server-only";
import nodemailer from "nodemailer";
import {
  passwordChangedEmail,
  passwordResetEmail,
  signupApprovedEmail,
  signupRejectedEmail,
  signupVerificationEmail,
  smtpTestEmail,
  type Mail,
} from "@/lib/email-template";
import { SITE_NAME } from "@/lib/share";
import type { Result } from "@/lib/result";

const DEFAULT_FROM = `${SITE_NAME} <no-reply@byjang.local>`;
const FROM = process.env.SMTP_FROM ?? DEFAULT_FROM;

// SMTP 설정이 없으면 null → 콘솔 폴백(로컬/CI). 운영에선 .env에 SMTP_* 지정.
// pool: 여러 통을 연결 몇 개로 나눠 보낼 때(sendSignupResults) — 끝나면 close.
function transport(pool?: { maxConnections: number }) {
  const host = process.env.SMTP_HOST;
  if (!host) return null;
  return nodemailer.createTransport({
    ...(pool && { pool: true, ...pool }),
    host,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined,
    // 시간 제한 — 기본(연결 2분·통신 10분)이면 메일 서버가 멈출 때 재설정·가입 요청이 그만큼 매달렸다.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}

// 로그용 이메일 가림(첫 글자만): person@example.com → p***@example.com
function maskEmail(email: string): string {
  const at = email.indexOf("@");
  return at > 0 ? `${email[0]}***${email.slice(at)}` : "***";
}

// 전송. SMTP 미설정이면 콘솔에 남기고 끝. 개발에선 fallbackLog(코드 등)까지 — 로컬에서 내용 확인용.
// 운영에선 재설정·가입 인증 코드와 전체 이메일을 로그에 남기지 않는다(로그를 보는 사람이 남의 계정을 가로챌 수 있음).
async function send(
  to: string,
  mail: Mail,
  fallbackLog: string,
  t = transport(),
) {
  if (!t) {
    if (process.env.NODE_ENV === "production")
      console.log(
        `[mailer] SMTP 미설정 — 메일을 보내지 않음(${maskEmail(to)}, ${mail.subject})`,
      );
    else console.log(`[mailer] SMTP 미설정 — ${to} ${fallbackLog}`);
    return;
  }
  await t.sendMail({ from: FROM, to, ...mail });
}

export async function sendPasswordResetCode(email: string, code: string) {
  await send(email, passwordResetEmail(code), `재설정 코드: ${code}`);
}

// 가입 이메일 인증 코드.
export async function sendSignupVerificationCode(email: string, code: string) {
  await send(email, signupVerificationEmail(code), `가입 인증 코드: ${code}`);
}

// 가입 승인·거절 결과 안내.
// contactEmail: 거절 메일에 넣을 문의 이메일(관리자 설정, 없으면 생략).
export async function sendSignupResult(
  email: string,
  nickname: string,
  result: "approved" | "rejected",
  contactEmail?: string,
) {
  const mail =
    result === "approved"
      ? signupApprovedEmail(nickname)
      : signupRejectedEmail(nickname, contactEmail);
  await send(email, mail, mail.subject);
}

// 가입 결과 여러 통(일괄 승인). 예전엔 한 통마다 새 연결을 맺고 차례로 보내 100명이면 관리자 화면이 시간 초과(504)를
// 받았다 → 연결 몇 개(pool)로 나눠 보내고 끝나면 닫는다. 한 통 실패는 나머지를 막지 않고 건수로 돌려준다.
export const SIGNUP_MAIL_CONNECTIONS = 3;
export async function sendSignupResults(
  items: {
    email: string;
    nickname: string;
    result: "approved" | "rejected";
  }[],
): Promise<{ sent: number; failed: number }> {
  if (items.length === 0) return { sent: 0, failed: 0 };
  const t = transport({ maxConnections: SIGNUP_MAIL_CONNECTIONS });
  let failed = 0;
  try {
    // pool이 연결 수만큼만 동시에 보내고 나머지는 줄을 세운다.
    await Promise.all(
      items.map(async ({ email, nickname, result }) => {
        const mail =
          result === "approved"
            ? signupApprovedEmail(nickname)
            : signupRejectedEmail(nickname);
        try {
          await send(email, mail, mail.subject, t);
        } catch (e) {
          failed++;
          console.error(
            `[mailer] 가입 결과 메일 실패(${maskEmail(email)}):`,
            e instanceof Error ? e.message : String(e),
          );
        }
      }),
    );
  } finally {
    t?.close();
  }
  return { sent: items.length - failed, failed };
}

// 로그인 상태 비밀번호 변경 알림(본인이 아니면 재설정하도록).
export async function sendPasswordChanged(email: string, nickname: string) {
  const mail = passwordChangedEmail(nickname);
  await send(email, mail, mail.subject);
}

// 관리자 설정 화면용 SMTP 설정 요약. 비밀번호는 있는지만, 사용자명(SES면 액세스 키 id)은 앞뒤만 보이게 가린다.
export type SmtpStatus = {
  configured: boolean;
  host: string | null;
  port: number;
  secure: boolean;
  user: string | null;
  hasPassword: boolean;
  from: string;
};

function maskUser(u: string): string {
  return u.length <= 6 ? "…" : `${u.slice(0, 4)}…${u.slice(-2)}`;
}

export function smtpStatus(
  env: Record<string, string | undefined> = process.env,
): SmtpStatus {
  const host = env.SMTP_HOST || null;
  return {
    configured: !!host,
    host,
    port: Number(env.SMTP_PORT ?? 587),
    secure: env.SMTP_SECURE === "true",
    user: env.SMTP_USER ? maskUser(env.SMTP_USER) : null,
    hasPassword: !!env.SMTP_PASS,
    from: env.SMTP_FROM ?? DEFAULT_FROM,
  };
}

// 테스트 메일 발송(관리자 설정). 미설정이면 보내지 않고, 실패는 SMTP 서버 응답(인증 실패 등)을 그대로 돌려준다.
export async function sendTestMail(to: string): Promise<Result> {
  const t = transport();
  if (!t) return { ok: false, error: "SMTP가 설정되지 않았습니다." };
  try {
    await t.sendMail({ from: FROM, to, ...smtpTestEmail() });
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      error: msg.length > 200 ? `${msg.slice(0, 200)}…` : msg,
    };
  }
}
