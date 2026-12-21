"use server";
import { redirect } from "next/navigation";
import { createAdminSession, deleteSession } from "@/lib/session";
import { matchTotpStep } from "@/lib/totp";
import { consumeTotpStep, ensureAdminUser } from "@/lib/admin-user";
import { safeEqual } from "@/lib/safe-equal";
import { clientIpKey } from "@/lib/form-guard";
import { allowAction, refundAction, TOO_MANY_REQUESTS } from "@/lib/rate-limit";
import { adminCredentialFingerprint } from "@/lib/admin-credential";
import {
  adminDevice,
  currentAdminDevice,
  isTrustedDevice,
  rememberDevice,
} from "@/lib/trusted-device";

export type LoginState = { error?: string } | undefined;

// ADMIN_PASSWORD가 비어 있으면 항상 거부 — 빈 입력과 빈 기대값이 일치해 로그인되는 일이 없게(cron 시크릿과 동일).
function passwordMatches(input: string): boolean {
  const expected = process.env.ADMIN_PASSWORD ?? "";
  return expected !== "" && safeEqual(input, expected);
}

export async function login(
  _state: LoginState,
  formData: FormData,
): Promise<LoginState> {
  // 무차별 대입 방지 — TOTP 미설정이면 비밀번호가 유일한 방어선. 시도는 먼저 차감하고(동시 요청도
  // 한도를 넘지 못하게) 로그인에 성공하면 돌려준다(맞는 로그인은 세지 않음).
  // 전체 한도(여러 IP로 나눠 대입해도 묶음)는 남이 틀린 시도로 채워 관리자를 잠글 수 있어, 전에 로그인한
  // 기기(신뢰 기기 쿠키)는 건너뛴다 — 처음 보는 기기의 분산 대입은 계속 막힌다.
  const ip = await clientIpKey();
  const trusted = await isTrustedDevice(await currentAdminDevice());
  if (!allowAction("adminLogin", ip)) return { error: TOO_MANY_REQUESTS };
  if (!trusted && !allowAction("adminLoginGlobal", "all")) {
    refundAction("adminLogin", ip); // 전체 한도에 막힌 시도는 이 IP 몫으로 세지 않는다
    return { error: TOO_MANY_REQUESTS };
  }
  const password = String(formData.get("password") ?? "");
  // ADMIN_TOTP_SECRET가 설정돼 있으면 2단계(비밀번호 + Google Authenticator OTP).
  // 미설정이면 비밀번호만으로 동작(롤아웃 중 잠김 방지).
  const secret = process.env.ADMIN_TOTP_SECRET;
  const okPassword = passwordMatches(password);
  const step = secret
    ? matchTotpStep(secret, String(formData.get("code") ?? ""))
    : null;
  if (!okPassword || (secret && step === null)) {
    return {
      error: secret
        ? "비밀번호 또는 인증 코드가 올바르지 않습니다."
        : "비밀번호가 올바르지 않습니다.",
    };
  }
  // 시스템 계정 행(세션 버전·사용한 TOTP 스텝 보관)이 없으면 먼저 만든다 — 첫 로그인에 잠기지 않게.
  const admin = await ensureAdminUser();
  // 같은 코드 재사용 방지: 비밀번호까지 맞을 때만 스텝을 사용 처리(남이 코드를 소모시키지 못하게).
  if (step !== null && !(await consumeTotpStep(step)))
    return {
      error:
        "이미 사용한 인증 코드입니다. 다음 코드가 표시되면 다시 입력하세요.",
    };
  refundAction("adminLogin", ip);
  if (!trusted) refundAction("adminLoginGlobal", "all");
  await rememberDevice(
    adminDevice(admin.sessionVersion, adminCredentialFingerprint(process.env)),
  );
  await createAdminSession(admin.sessionVersion);
  redirect("/admin");
}

export async function logout() {
  await deleteSession();
  redirect("/");
}
