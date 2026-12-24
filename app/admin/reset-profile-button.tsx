"use client";
import ConfirmDialog from "@/app/confirm-dialog";
import { resetProfileAction } from "@/app/admin/reports/actions";

// 회원 상세의 프로필 초기화 — 신고가 없어도 관리자가 부적절한 닉네임·사진·소개를 바로 정리(예전엔 신고 큐에서만).
// 처리는 신고 큐와 같다(사진·소개 삭제, 임시 닉네임, 대기 신고 처리, 회원·신고자 알림, 감사 기록).
export default function ResetProfileButton({
  id,
  label,
}: {
  id: string;
  label: string;
}) {
  return (
    <ConfirmDialog
      triggerLabel="프로필 초기화"
      triggerAriaLabel={`‘${label}’ 프로필 초기화`}
      triggerClassName="rounded border border-red-300 px-2 py-1 text-red-600 disabled:opacity-50 dark:text-red-400"
      title="프로필을 초기화할까요?"
      desc={`‘${label}’ 회원의 사진·소개를 지우고 닉네임을 임시 이름(회원 + 숫자·문자)으로 바꿉니다. 회원에게 알리고, 회원은 내 정보에서 다시 설정할 수 있습니다.`}
      confirmLabel="초기화"
      confirmClassName="bg-red-600"
      onConfirm={() => resetProfileAction(id)}
    />
  );
}
