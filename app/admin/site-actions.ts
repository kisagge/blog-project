"use server";
import { revalidatePath } from "next/cache";
import { verifySession } from "@/lib/dal";
import type { FormState } from "@/lib/form-state";
import { setAbout, setContactEmail, setPublicEnabled } from "@/lib/site-config";
import {
  bumpAdminSessionVersion,
  getAdminUser,
  setAdminNickname,
} from "@/lib/admin-user";
import { createAdminSession } from "@/lib/session";
import { AboutSchema, ResetEmailSchema } from "@/lib/validation";
import { sendTestMail } from "@/lib/mailer";
import { allowAction, TOO_MANY_REQUESTS } from "@/lib/rate-limit";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { clearPublicCaches } from "@/lib/public-cache";

// 관리자 사이트 설정 액션: 점검 모드, 관리자 닉네임, 관리자 세션, 메일 발송 테스트, 소개 페이지, 문의 이메일.

// 사이트 점검 토글: 공개 사이트(홈+피드)를 비어드민에게 열고/닫는다.
export async function setSitePublic(formData: FormData) {
  await verifySession();
  const enabled = formData.get("enabled") === "true";
  await setPublicEnabled(enabled);
  await logAudit({
    action: "site.public",
    targetType: "site",
    summary: enabled ? "사이트 공개(점검 해제)" : "사이트 점검 모드 전환",
  });
  revalidatePath("/", "layout"); // 홈·피드·점검 페이지 모두 갱신
  revalidatePath("/admin");
}

// 관리자 닉네임 변경. 회원이 쓰는 닉네임(변형 포함)이면 칸 오류로 돌려준다(입력 유지).
export async function setAdminNicknameAction(
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  await verifySession();
  const nickname = String(formData.get("nickname") ?? "");
  const res = await setAdminNickname(nickname);
  if (!res.ok)
    return { errors: { nickname: [res.error] }, values: { nickname } };
  await logAudit({
    action: "admin.nickname",
    targetType: "admin",
    summary: `관리자 닉네임 변경: ${res.value}`,
  });
  revalidatePath("/admin/settings");
  return { done: true, values: { nickname: res.value } };
}

// 관리자 "다른 모든 기기에서 로그아웃": 세션 버전 +1로 기존 관리자 토큰을 모두 무효화하고,
// 이 기기는 새 버전으로 다시 발급해 로그인 유지(공용 PC에 남긴 세션·탈취 의심 시).
export async function logoutOtherAdminSessionsAction(
  _state: FormState,
): Promise<FormState> {
  await verifySession();
  const sv = await bumpAdminSessionVersion();
  await createAdminSession(sv);
  await logAudit({
    action: "admin.sessions",
    targetType: "admin",
    summary: "관리자 세션: 다른 모든 기기에서 로그아웃",
  });
  return { done: true };
}

// 메일 발송 테스트: 입력한 주소로 테스트 메일을 보내 SMTP 연결·인증·보내는 주소를 확인(남용 방지 한도, 감사 로그).
export async function sendTestMailAction(
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  await verifySession();
  const values = { email: String(formData.get("email") ?? "") };
  const parsed = ResetEmailSchema.safeParse(values);
  if (!parsed.success)
    return { errors: parsed.error.flatten().fieldErrors, values };
  if (!allowAction("smtpTest", "admin")) return { error: TOO_MANY_REQUESTS };
  const res = await sendTestMail(parsed.data.email);
  if (!res.ok) return { error: `발송 실패: ${res.error}`, values };
  await logAudit({
    action: "site.smtp-test",
    targetType: "site",
    summary: `테스트 메일 발송: ${parsed.data.email}`,
  });
  return { done: true };
}

export type AboutFormState = FormState;

// 소개 페이지 본문 저장(관리자). 비우면 /about·내비 링크가 숨겨진다. 레이아웃(내비)까지 재검증.
export async function saveAboutAction(
  _state: AboutFormState,
  formData: FormData,
): Promise<AboutFormState> {
  await verifySession();
  const parsed = AboutSchema.safeParse({
    content: String(formData.get("content") ?? ""),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await setAbout(parsed.data.content);
  await logAudit({
    action: "site.about",
    targetType: "site",
    summary: parsed.data.content.trim()
      ? `소개 페이지 저장(${parsed.data.content.trim().length}자)`
      : "소개 페이지 비움(비공개)",
  });
  revalidatePath("/", "layout");
  clearPublicCaches(); // sitemap(소개 페이지 유무·수정 시각)
  return { done: true };
}

// 문의 이메일 저장(관리자). 비우면 문의 화면·메뉴·로그인 화면 안내 링크가 숨겨진다 → 레이아웃까지 재검증.
export async function setContactEmailAction(
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  await verifySession();
  const email = String(formData.get("email") ?? "");
  const res = await setContactEmail(email);
  if (!res.ok) return { errors: { email: [res.error] }, values: { email } };
  await logAudit({
    action: "admin.contact",
    targetType: "site",
    summary: res.value
      ? `문의 이메일 설정: ${res.value}`
      : "문의 이메일 비움(문의 화면 숨김)",
  });
  revalidatePath("/", "layout");
  return { done: true, values: { email: res.value } };
}

// 관리자 글에 달린 댓글 알림 켜기/끄기(관리자 알림을 받는 계정 행의 notifyOnComment). 예전엔 회원만 설정 화면이
// 있어 관리자는 끌 방법이 없었다. 가입 신청·신고 알림은 운영에 필요해 항상 받는다.
export async function setAdminCommentNotifyAction(
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  await verifySession();
  const on = formData.get("onComment") === "on";
  await prisma.user.update({
    where: { id: (await getAdminUser()).id },
    data: { notifyOnComment: on },
  });
  revalidatePath("/admin/settings");
  return { done: true, values: { onComment: on ? "on" : "" } };
}
