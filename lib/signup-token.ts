import "server-only";
import { cookies } from "next/headers";
import { signJwt, verifyJwt } from "@/lib/jwt";
import { baseCookieOptions } from "@/lib/cookie-options";
import { SIGNUP_VERIFY_WINDOW_MS } from "@/lib/signup-policy";

// 가입 이메일 인증 단계용 서명 쿠키(세션·재설정 쿠키와 분리). 어떤 이메일의 신청을 인증 중인지.
const COOKIE = "signupverify";
const MAX_AGE_S = SIGNUP_VERIFY_WINDOW_MS / 1000;

export type SignupCookie = {
  email: string;
  nonce?: string; // 이 신청의 번호(User.signupNonce) — 코드 확인 때 같은 신청인지 본다. 없으면 도입 전 쿠키
  expiresAt: string; // 코드 만료(타이머 표시용), ISO
  // 인증 완료. 완료해도 쿠키를 지우지 않는다 — 서버 액션에서 쿠키를 바꾸면 현재 페이지가 다시 그려지는데,
  // 지우면 그 재렌더가 쿠키 없음으로 보고 가입 화면으로 보내 완료 안내가 사라진다. 대신 완료 화면을 그린다.
  verified?: boolean;
};

export async function setSignupCookie(data: SignupCookie) {
  const token = await signJwt(data, MAX_AGE_S);
  (await cookies()).set(COOKIE, token, {
    ...baseCookieOptions(),
    maxAge: MAX_AGE_S,
  });
}

export async function getSignupCookie(): Promise<SignupCookie | undefined> {
  return verifyJwt<SignupCookie>((await cookies()).get(COOKIE)?.value);
}
