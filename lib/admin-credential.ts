import { createHmac } from "crypto";

// 관리자 자격증명 지문: 관리자 세션 토큰에 싣고 요청마다 현재 env로 다시 계산해 비교한다.
// 관리자는 env 비밀번호로 로그인해 "비밀번호 변경 = 다른 세션 종료"가 자동으로 되지 않으므로,
// ADMIN_PASSWORD·ADMIN_TOTP_SECRET을 바꿔 재배포하면 기존 관리자 세션이 모두 끊기게 한다.
// SESSION_SECRET을 키로 한 HMAC — 토큰(서명만 되고 내용은 읽힘)에 실려도 비밀번호를 대입해 맞춰 볼 수 없다.
export function adminCredentialFingerprint(
  env: Record<string, string | undefined>,
): string {
  return createHmac("sha256", `admin-credential:${env.SESSION_SECRET ?? ""}`)
    .update(`${env.ADMIN_PASSWORD ?? ""}\0${env.ADMIN_TOTP_SECRET ?? ""}`)
    .digest("base64url")
    .slice(0, 22);
}
