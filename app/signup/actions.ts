"use server";
import { redirect } from "next/navigation";
import { ResetCodeSchema, SignupSchema, fieldErrors } from "@/lib/validation";
import { createPendingUser } from "@/lib/users";
import { NICKNAME_TAKEN_MESSAGE } from "@/lib/nickname";
import { clientIpKey, guardPublicForm } from "@/lib/form-guard";
import { notifyAdminSignup } from "@/lib/notifications";
import { swallow } from "@/lib/log";
import {
  submittedValues,
  type FormState,
  type SimpleFormState,
} from "@/lib/form-state";
import { allowAction, TOO_MANY_REQUESTS } from "@/lib/rate-limit";
import {
  emailVerificationEnabled,
  issueSignupCode,
  verifySignupCode,
} from "@/lib/email-verification";
import { getSignupCookie, setSignupCookie } from "@/lib/signup-token";

export type SignupState = FormState;
export type SignupVerifyState =
  (SimpleFormState & { done?: boolean }) | undefined;

// 관리자에게 새 신청 알림(best-effort — 알림 실패가 가입 접수를 막지 않게).
async function notifyAdmin(nickname: string) {
  try {
    await notifyAdminSignup(nickname);
  } catch (e) {
    swallow("signup:notify-admin")(e);
  }
}

export async function signup(
  _state: SignupState,
  formData: FormData,
): Promise<SignupState> {
  // 가입 스팸·이메일 열거 방지(IP당 한도 + CAPTCHA).
  const values = submittedValues(formData, ["email", "nickname"]); // 비밀번호 제외
  const blocked = await guardPublicForm("signup", formData);
  if (blocked) return { error: blocked, values };

  const parsed = SignupSchema.safeParse({
    email: String(formData.get("email") ?? ""),
    nickname: String(formData.get("nickname") ?? ""),
    password: String(formData.get("password") ?? ""),
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };
  const res = await createPendingUser(parsed.data, {
    verify: emailVerificationEnabled(),
  });
  if (!res.ok)
    // 닉네임 중복은 그 칸의 오류로(aria-invalid·설명 연결) — 내 정보 수정과 같은 방식.
    return res.error === NICKNAME_TAKEN_MESSAGE
      ? { errors: { nickname: [res.error] }, values }
      : { error: res.error, values };

  // 이메일 인증이 필요하면 코드를 보내고 인증 화면으로 — 관리자 알림은 인증을 마친 뒤.
  if (res.value.needsVerification) {
    const email = parsed.data.email; // 스키마가 정규화(소문자·trim)
    if (!allowAction("signupCodeIssue", email))
      return { error: TOO_MANY_REQUESTS, values };
    // redirect는 try 밖(NEXT_REDIRECT 보존).
    try {
      const { expiresAt } = await issueSignupCode(email);
      await setSignupCookie({
        email,
        nonce: res.value.signupNonce,
        expiresAt: expiresAt.toISOString(),
      });
    } catch (e) {
      swallow("signup:issue-code")(e);
      return {
        error:
          "인증 코드 전송 중 문제가 발생했어요. 잠시 후 다시 시도해 주세요.",
        values,
      };
    }
    redirect("/signup/verify");
  }
  await notifyAdmin(parsed.data.nickname.trim());
  return { done: true };
}

// 가입 이메일 인증 코드 확인 → 통과하면 신청이 관리자에게 넘어간다(알림).
export async function verifySignupCodeAction(
  _state: SignupVerifyState,
  formData: FormData,
): Promise<SignupVerifyState> {
  const cookie = await getSignupCookie();
  if (!cookie) redirect("/signup");
  if (cookie.verified) return { done: true }; // 이미 인증함(다시 제출) — 재확인·중복 알림 없이
  const parsed = ResetCodeSchema.safeParse({
    code: String(formData.get("code") ?? ""),
  });
  if (!parsed.success) return { error: "6자리 숫자 코드를 입력하세요." };
  // 코드 대입 방지: 이메일당(IP 교체 무력화) + IP당(여러 이메일 두드리기) 둘 다 통과해야 확인.
  if (
    !allowAction("signupVerifyIp", await clientIpKey()) ||
    !allowAction("signupVerifyEmail", cookie.email)
  )
    return { error: TOO_MANY_REQUESTS };
  const res = await verifySignupCode(
    cookie.email,
    parsed.data.code,
    cookie.nonce,
  );
  if (!res.ok) return { error: res.error };
  await setSignupCookie({ ...cookie, verified: true });
  await notifyAdmin(res.value.nickname);
  return { done: true };
}

// 재전송: 쿠키의 이메일로 코드 재발급 + 타이머 갱신. 발급 한도를 넘으면 새 코드 없이 화면 유지.
// 결과는 주소(?resent=1|limit|error)로 화면에 알린다 — 예전엔 보냈는지·한도에 걸렸는지 아무 반응이 없어
// 여러 번 누르다 오히려 한도에 걸렸다.
export async function resendSignupCode() {
  const cookie = await getSignupCookie();
  if (!cookie) redirect("/signup");
  if (cookie.verified) redirect("/signup/verify");
  if (!allowAction("signupCodeIssue", cookie.email))
    redirect("/signup/verify?resent=limit");
  let ok = true;
  try {
    const { expiresAt } = await issueSignupCode(cookie.email);
    await setSignupCookie({
      email: cookie.email,
      nonce: cookie.nonce,
      expiresAt: expiresAt.toISOString(),
    });
  } catch (e) {
    swallow("signup:resend-code")(e);
    ok = false;
  }
  redirect(`/signup/verify?resent=${ok ? "1" : "error"}`);
}
