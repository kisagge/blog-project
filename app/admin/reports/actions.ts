"use server";
import { revalidatePath } from "next/cache";
import { verifySession } from "@/lib/dal";
import {
  hideTarget,
  unhideTarget,
  dismissReports,
  countPendingReportTargets,
  findReportTarget,
  resetReportedProfile,
  type HideableTargetType,
  type ReportTarget,
} from "@/lib/reports";
import type { ReportTargetType } from "@/lib/report-reasons";
import {
  notifyContentModeration,
  notifyProfileReset,
  notifyReportersResult,
} from "@/lib/notifications";
import { deleteOwnedUpload } from "@/lib/uploads";
import { publishReports } from "@/lib/events";
import { logAudit } from "@/lib/audit";
import { swallow } from "@/lib/log";
import { clearPublicCaches } from "@/lib/public-cache";

// 가릴 수 있는 대상(댓글·글) / 신고 대상 전체(+ 프로필 — 기각·초기화).
function isHideable(v: string): v is HideableTargetType {
  return v === "comment" || v === "feed";
}
function isTargetType(v: string): v is ReportTargetType {
  return isHideable(v) || v === "user";
}

function revalidate(
  target: Pick<ReportTarget, "targetType" | "targetId" | "slug">,
) {
  revalidatePath("/admin/reports"); // 대기 탭
  revalidatePath("/admin/reports/hidden"); // 가려진 탭(숨김/복구로 양쪽 변동)
  // 숨김/복구·초기화 즉시 공개 화면 반영
  if (target.targetType === "user") revalidatePath(`/u/${target.targetId}`);
  else revalidatePath(`/feed/${target.slug}`);
  // 글: RSS·sitemap·태그 글 수 캐시도(관리자가 전체 공개로 바꾼 회원 글이면 본문이 RSS 캐시에 남아 있었다)
  if (target.targetType === "feed") clearPublicCaches();
  revalidatePath("/admin/members", "layout"); // 회원 상세의 글·댓글 목록(숨김 표시)
}

// pending 대상 수를 관리자 라이브 배지로 전파.
async function broadcastReportCount() {
  publishReports(await countPendingReportTargets());
}

// 처리 결과를 이번에 처리한 신고의 신고자들에게. 알림 실패는 처리(숨김·기각)를 되돌리지 않는다.
async function notifyReporters(
  reporterIds: string[],
  targetType: ReportTargetType,
  hidden: boolean,
) {
  if (reporterIds.length === 0) return;
  try {
    await notifyReportersResult({ reporterIds, targetType, hidden });
  } catch (e) {
    swallow("notify:report-result")(e);
  }
}

// 숨김·해제 결과를 회원 작성자에게(관리자·탈퇴 회원 콘텐츠는 authorId null → 생략).
async function notifyAuthor(target: ReportTarget, hidden: boolean) {
  if (!target.authorId || target.targetType === "user") return;
  await notifyContentModeration({
    userId: target.authorId,
    targetType: target.targetType,
    targetId: target.targetId,
    slug: target.slug,
    hidden,
  });
}

// 서버 액션 인자는 클라이언트가 임의로 보낼 수 있다 — 대상 종류만 받고, 글 주소·작성자는 DB 값으로.

// 대상 숨김(신고 resolved 처리) + 작성자 알림.
export async function hideTargetAction(targetType: string, targetId: string) {
  await verifySession();
  if (!isHideable(targetType)) return;
  const target = await hideTarget(targetType, targetId);
  if (!target) return;
  await logAudit({
    action: "report.hide",
    targetType: "report",
    targetId,
    summary: `신고 대상 숨김(${targetType})`,
  });
  revalidate(target);
  await broadcastReportCount();
  await notifyAuthor(target, true);
  await notifyReporters(target.reporterIds, targetType, true);
}

// 숨김 해제(복구) + 작성자 알림. pending 수는 불변(신고는 이미 resolved).
export async function unhideTargetAction(targetType: string, targetId: string) {
  await verifySession();
  if (!isHideable(targetType)) return;
  const target = await unhideTarget(targetType, targetId);
  if (!target) return;
  await logAudit({
    action: "report.unhide",
    targetType: "report",
    targetId,
    summary: `숨김 해제·복구(${targetType})`,
  });
  revalidate(target);
  await notifyAuthor(target, false);
}

// 신고 기각(숨김 없이 dismissed).
export async function dismissReportsAction(
  targetType: string,
  targetId: string,
) {
  await verifySession();
  if (!isTargetType(targetType)) return;
  const target = await findReportTarget(targetType, targetId);
  const reporterIds = await dismissReports(targetType, targetId);
  await logAudit({
    action: "report.dismiss",
    targetType: "report",
    targetId,
    summary: `신고 기각(${targetType})`,
  });
  if (target) revalidate(target);
  await broadcastReportCount();
  await notifyReporters(reporterIds, targetType, false);
}

// 신고된 프로필 초기화(사진·소개 삭제, 임시 닉네임) + 회원·신고자 알림. 프로필은 가릴 수 없어 내용을 비운다.
export async function resetProfileAction(userId: string) {
  await verifySession();
  const res = await resetReportedProfile(userId);
  if (!res) return;
  await logAudit({
    action: "report.profile-reset",
    targetType: "member",
    targetId: userId,
    summary: `신고된 프로필 초기화: ${res.oldNickname}`,
  });
  // 옛 사진 파일(본인 아바타 업로드면, 아직 다른 곳에서 쓰지 않으면) 정리 — 실패해도 초기화는 유지.
  if (res.oldAvatarUrl)
    await deleteOwnedUpload(res.oldAvatarUrl, userId, "avatar").catch(
      swallow("report:profile-avatar"),
    );
  revalidate({ targetType: "user", targetId: userId, slug: "" });
  await broadcastReportCount();
  try {
    await notifyProfileReset(userId);
  } catch (e) {
    swallow("notify:profile-reset")(e);
  }
  await notifyReporters(res.reporterIds, "user", true);
}
