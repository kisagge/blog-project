import "server-only";
import { createHash } from "crypto";
import { cookies } from "next/headers";
import { signJwt, verifyJwt } from "@/lib/jwt";
import { baseCookieOptions } from "@/lib/cookie-options";
import { normalizeEmail } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { getAdminSessionVersion } from "@/lib/admin-user";
import { adminCredentialFingerprint } from "@/lib/admin-credential";

// 신뢰 기기 쿠키: 로그인에 성공한 기기를 기억한다. 계정을 묶는 한도(관리자 전체·회원 이메일당·재설정 이메일당)는
// 남이 틀린 시도로 채워 주인을 잠글 수 있는데(로그인 잠금 DoS), 이 쿠키가 있는 기기는 그 한도를 건너뛴다.
// 한도 우회일 뿐 로그인 자체를 허용하지 않는다(비밀번호·코드 확인은 그대로, IP당 한도도 그대로).
// 처음 보는 기기에서 여러 IP로 나눠 대입하는 것은 계속 막힌다. (OWASP의 device cookie 방식)
const COOKIE = "td";
const MAX_AGE_S = 180 * 24 * 60 * 60; // 180일
const MAX_SUBJECTS = 5; // 한 기기에서 쓰는 계정 수 상한(최근 것부터)
const TYP = "trusted-device"; // 다른 서명 토큰(세션·재설정 쿠키)을 이 쿠키로 바꿔 끼우지 못하게

// 쿠키에 넣는 대상은 로그인 당시 세션 버전에 묶는다 — 비밀번호 변경·다른 기기 로그아웃·차단(버전 +1) 뒤엔
// 예전 쿠키로 계정 한도를 건너뛸 수 없다(예전엔 이메일만 담아 180일 동안 그대로 유효했다).
// 회원 이메일 + 세션 버전 → 쿠키 값. 쿠키 내용은 읽을 수 있어 이메일 원문 대신 해시.
export function emailDevice(email: string, sessionVersion: number): string {
  const h = createHash("sha256").update(normalizeEmail(email)).digest("hex");
  return `e:${h.slice(0, 32)}:${sessionVersion}`;
}

// 관리자: 세션 버전(모든 기기 로그아웃) + 자격증명 지문(비밀번호·TOTP 시크릿 교체) 앞부분.
export function adminDevice(
  sessionVersion: number,
  fingerprint: string,
): string {
  return `admin:${sessionVersion}:${fingerprint.slice(0, 16)}`;
}

// 지금 이 이메일 계정의 대상(DB의 현재 세션 버전으로). 없는 계정이면 버전 0 — 쿠키와 맞을 일이 없다.
export async function memberDevice(email: string): Promise<string> {
  const u = await prisma.user.findUnique({
    where: { email: normalizeEmail(email) },
    select: { sessionVersion: true },
  });
  return emailDevice(email, u?.sessionVersion ?? 0);
}

export async function currentAdminDevice(): Promise<string> {
  return adminDevice(
    await getAdminSessionVersion(),
    adminCredentialFingerprint(process.env),
  );
}

type Payload = { typ: string; subs: string[] };

async function readSubjects(): Promise<string[]> {
  const p = await verifyJwt<Payload>((await cookies()).get(COOKIE)?.value);
  return p?.typ === TYP && Array.isArray(p.subs) ? p.subs : [];
}

export async function isTrustedDevice(subject: string): Promise<boolean> {
  return (await readSubjects()).includes(subject);
}

// 로그인 성공 뒤 이 기기를 기억(수명 갱신).
export async function rememberDevice(subject: string): Promise<void> {
  const subs = [
    subject,
    ...(await readSubjects()).filter((s) => s !== subject),
  ].slice(0, MAX_SUBJECTS);
  const token = await signJwt({ typ: TYP, subs }, MAX_AGE_S);
  (await cookies()).set(COOKIE, token, {
    ...baseCookieOptions(),
    maxAge: MAX_AGE_S,
  });
}
