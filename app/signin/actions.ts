"use server";
import { redirect } from "next/navigation";
import { authenticateMember } from "@/lib/users";
import { createMemberSession } from "@/lib/session";
import { guardPublicForm } from "@/lib/form-guard";
import { allowAction, refundAction, TOO_MANY_REQUESTS } from "@/lib/rate-limit";
import {
  emailDevice,
  isTrustedDevice,
  memberDevice,
  rememberDevice,
} from "@/lib/trusted-device";
import { normalizeEmail } from "@/lib/email";
import { safeNextPath } from "@/lib/next-path";

// email: 실패하면 입력한 이메일을 돌려줘 다시 채운다(React 19 폼 초기화 — 비밀번호는 돌려주지 않음).
export type SigninState = { error?: string; email?: string } | undefined;

export async function signin(
  _state: SigninState,
  formData: FormData,
): Promise<SigninState> {
  // 로그인 브루트포스 방지(IP당 한도 + CAPTCHA).
  const blocked = await guardPublicForm("signin", formData);
  if (blocked) return { error: blocked };

  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  // 이메일당 한도 — IP를 바꿔 가며 한 계정의 비밀번호를 대입하지 못하게(대소문자·공백만 다른 입력도 같은 계정).
  // 남이 틀린 시도로 채워 주인을 잠글 수 있어, 그 이메일로 로그인했던 기기(신뢰 기기)는 건너뛴다.
  // 먼저 차감하고 로그인에 성공하면 돌려준다(맞는 로그인은 세지 않음).
  const key = normalizeEmail(email);
  const trusted = await isTrustedDevice(await memberDevice(email));
  if (!trusted && !allowAction("signinEmail", key))
    return { error: TOO_MANY_REQUESTS };
  const res = await authenticateMember(email, password);
  if (!res.ok) return { error: res.error, email };
  if (!trusted) refundAction("signinEmail", key);
  await rememberDevice(emailDevice(email, res.user.sessionVersion));
  await createMemberSession(
    res.user.id,
    res.user.nickname,
    res.user.sessionVersion,
  );
  // 로그인 전에 보던 화면으로(폼 값은 조작될 수 있어 다시 검사 — 사이트 안 경로만, 아니면 홈).
  redirect(safeNextPath(formData.get("next")) ?? "/");
}
