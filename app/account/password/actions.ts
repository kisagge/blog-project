"use server";
import { getMemberSession } from "@/lib/dal";
import { createMemberSession } from "@/lib/session";
import { changeMemberPassword, WRONG_CURRENT_PASSWORD } from "@/lib/users";
import { sendPasswordChanged } from "@/lib/mailer";
import { swallow } from "@/lib/log";
import { ChangePasswordSchema } from "@/lib/validation";
import { allowAction, TOO_MANY_REQUESTS } from "@/lib/rate-limit";
import { LOGIN_REQUIRED, type FormState } from "@/lib/form-state";

export type PasswordState = FormState;

// 로그인 상태 비밀번호 변경: 현재 비밀번호 확인(회원당 요청 제한) → 변경(세션 버전 +1로 다른 기기 로그아웃)
// → 이 기기는 새 버전으로 세션 재발급(로그인 유지) → 변경 알림 메일(실패해도 변경은 완료).
export async function changePasswordAction(
  _state: PasswordState,
  formData: FormData,
): Promise<PasswordState> {
  const session = await getMemberSession();
  if (!session) return { error: LOGIN_REQUIRED };
  const parsed = ChangePasswordSchema.safeParse({
    current: formData.get("current"),
    password: formData.get("password"),
    confirm: formData.get("confirm"),
  });
  if (!parsed.success) return { errors: parsed.error.flatten().fieldErrors };
  if (!allowAction("passwordChange", session.userId))
    return { error: TOO_MANY_REQUESTS };

  const { current, password } = parsed.data;
  const res = await changeMemberPassword(session.userId, current, password);
  if (!res.ok)
    return res.error === WRONG_CURRENT_PASSWORD
      ? { errors: { current: [res.error] } }
      : { error: res.error };

  const { nickname, sessionVersion, email } = res.value;
  await createMemberSession(session.userId, nickname, sessionVersion);
  try {
    await sendPasswordChanged(email, nickname);
  } catch (e) {
    swallow("account:password-mail")(e);
  }
  return { done: true };
}
