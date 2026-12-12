"use server";
import { redirect } from "next/navigation";
import { authenticateMember } from "@/lib/users";
import { createMemberSession } from "@/lib/session";
import { guardPublicForm } from "@/lib/form-guard";
import type { SimpleFormState } from "@/lib/form-state";
import { allowAction, TOO_MANY_REQUESTS } from "@/lib/rate-limit";
import { normalizeEmail } from "@/lib/email";

export type SigninState = SimpleFormState;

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
  if (!allowAction("signinEmail", normalizeEmail(email)))
    return { error: TOO_MANY_REQUESTS };
  const res = await authenticateMember(email, password);
  if (!res.ok) return { error: res.error };
  await createMemberSession(
    res.user.id,
    res.user.nickname,
    res.user.sessionVersion,
  );
  redirect("/");
}
