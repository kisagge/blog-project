"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { verifySession } from "@/lib/dal";
import {
  approveUser,
  blockUser,
  unblockUser,
  rejectUser,
  restoreRejectedUser,
} from "@/lib/users";
import { logAudit } from "@/lib/audit";
import { withdrawMember } from "@/lib/withdrawal";
import { sendSignupResult, sendSignupResults } from "@/lib/mailer";
import { swallow } from "@/lib/log";
import { readContactEmail } from "@/lib/site-config";

// 관리자 회원 액션: 가입 승인·거절, 차단·해제.

// 감사 요약용: 회원 닉네임(없으면 id 일부).
async function memberLabel(id: string): Promise<string> {
  const u = await prisma.user.findUnique({
    where: { id },
    select: { nickname: true },
  });
  return u?.nickname ?? id.slice(0, 8);
}

// 승인·거절 결과를 신청자에게 메일로(best-effort — 메일 실패가 처리를 되돌리지 않게).
async function mailSignupResult(id: string, result: "approved" | "rejected") {
  const u = await prisma.user.findUnique({
    where: { id },
    select: { email: true, nickname: true },
  });
  if (!u) return;
  try {
    // 거절 메일엔 문의 이메일(설정돼 있으면) — 사유를 보내지 않으니 물어볼 곳이 필요하다.
    const contact = result === "rejected" ? await readContactEmail() : "";
    await sendSignupResult(u.email, u.nickname, result, contact || undefined);
  } catch (e) {
    swallow("member:signup-mail")(e);
  }
}

// 한 명 승인 + 감사 기록(메일은 호출부가). 이메일 인증 전·이미 처리된 신청은 승인하지 않는다(false).
async function approveOne(id: string): Promise<boolean> {
  if (!(await approveUser(id))) return false;
  await logAudit({
    action: "member.approve",
    targetType: "member",
    targetId: id,
    summary: `회원 승인: ${await memberLabel(id)}`,
  });
  return true;
}

export async function approveUserAction(formData: FormData) {
  await verifySession();
  const id = String(formData.get("id") ?? "");
  if (await approveOne(id)) await mailSignupResult(id, "approved");
  revalidatePath("/admin", "layout"); // 회원 관리 탭(대기/회원) 모두 갱신
}

const BULK_APPROVE_MAX = 100;

// 선택한 신청 일괄 승인(대기 목록 체크박스). 예전엔 신청이 몰리면 한 명씩 눌러야 했다. 사람마다 메일·감사 기록은
// 한 명 승인과 같고, 처리할 수 없는 신청(인증 전·이미 처리됨·없는 id)은 건너뛴다. 한 번에 최대 100명.
export async function approveUsersAction(formData: FormData) {
  await verifySession();
  const ids = [
    ...new Set(
      formData
        .getAll("ids")
        .map((v) => String(v))
        .filter(Boolean),
    ),
  ].slice(0, BULK_APPROVE_MAX);
  const approved: string[] = [];
  for (const id of ids) if (await approveOne(id)) approved.push(id);
  revalidatePath("/admin", "layout");
  // 결과 메일은 응답을 기다리게 하지 않고 뒤에서(연결 몇 개로 묶어). 예전엔 한 명씩 새 연결로 보내 100명이면 504.
  // 메일 실패는 승인을 되돌리지 않는다(best-effort).
  if (approved.length > 0)
    void mailApproved(approved).catch(swallow("member:signup-mail"));
}

async function mailApproved(ids: string[]) {
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, email: true, nickname: true },
  });
  const order = new Map(ids.map((id, i) => [id, i]));
  users.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  const { failed } = await sendSignupResults(
    users.map((u) => ({
      email: u.email,
      nickname: u.nickname,
      result: "approved" as const,
    })),
  );
  if (failed > 0)
    console.warn(`[member] 일괄 승인 메일 ${failed}/${users.length}통 실패`);
}

// 거절된 신청을 다시 승인 대기로(거절 탭). 실수로 거절한 신청을 찾아 되돌릴 수 있게.
export async function restoreRejectedAction(formData: FormData) {
  await verifySession();
  const id = String(formData.get("id") ?? "");
  if (!(await restoreRejectedUser(id))) return;
  await logAudit({
    action: "member.restore",
    targetType: "member",
    targetId: id,
    summary: `거절 취소(대기로): ${await memberLabel(id)}`,
  });
  revalidatePath("/admin", "layout");
}

export async function rejectUserAction(formData: FormData) {
  await verifySession();
  const id = String(formData.get("id") ?? "");
  const reason = String(formData.get("reason") ?? "");
  if (!(await rejectUser(id, reason))) return; // 이미 처리된 신청(오래 열어 둔 탭) — 메일·기록 없음
  await mailSignupResult(id, "rejected"); // 사유는 신청자에게 보내지 않음(관리자 참고용)
  await logAudit({
    action: "member.reject",
    targetType: "member",
    targetId: id,
    summary: `회원 거절: ${await memberLabel(id)}${reason ? ` (${reason})` : ""}`,
  });
  revalidatePath("/admin", "layout");
}

export async function blockUserAction(formData: FormData) {
  await verifySession();
  const id = String(formData.get("id") ?? "");
  if (!(await blockUser(id))) return;
  await logAudit({
    action: "member.block",
    targetType: "member",
    targetId: id,
    summary: `회원 차단: ${await memberLabel(id)}`,
  });
  revalidatePath("/admin/members", "layout"); // 목록 + 회원 상세
}

export async function unblockUserAction(formData: FormData) {
  await verifySession();
  const id = String(formData.get("id") ?? "");
  if (!(await unblockUser(id))) return;
  await logAudit({
    action: "member.unblock",
    targetType: "member",
    targetId: id,
    summary: `회원 차단 해제: ${await memberLabel(id)}`,
  });
  revalidatePath("/admin/members", "layout"); // 목록 + 회원 상세
}

// 차단 회원 탈퇴 처리(관리자 대행). 차단 회원은 로그인할 수 없어 스스로 탈퇴할 수 없으므로,
// 삭제 요청을 받으면 관리자가 처리한다. 글·댓글은 "탈퇴한 회원"으로 남고, 이메일은 해시로만 남아 재가입을 막는다.
export async function withdrawMemberAction(formData: FormData) {
  await verifySession();
  const id = String(formData.get("id") ?? "");
  const u = await prisma.user.findUnique({
    where: { id },
    select: { nickname: true, status: true },
  });
  if (u?.status !== "blocked") return; // 일반 회원은 본인이 직접 탈퇴
  const res = await withdrawMember(id, { deletePosts: false });
  if (!res.ok) return;
  await logAudit({
    action: "member.withdraw",
    targetType: "member",
    targetId: id,
    summary: `차단 회원 탈퇴 처리: ${u.nickname}`,
  });
  revalidatePath("/admin/members", "layout"); // 목록 + 회원 상세
}
