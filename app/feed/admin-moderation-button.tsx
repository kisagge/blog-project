"use client";
import ConfirmDialog from "@/app/confirm-dialog";
import {
  hideTargetAction,
  unhideTargetAction,
} from "@/app/admin/reports/actions";

const NOUN = { feed: "글", comment: "댓글" } as const;

// 관리자: 신고가 없어도 회원 글·댓글을 바로 숨김/숨김 해제(신고 처리와 같은 동작·작성자 알림).
// 글 상세 화면(글)과 관리자 회원 상세(글·댓글 목록)에서 쓴다. label은 목록에서 버튼을 대상별로 구별하는 이름.
export default function AdminModerationButton({
  targetType = "feed",
  targetId,
  hidden,
  label,
}: {
  targetType?: "feed" | "comment";
  targetId: string;
  hidden: boolean;
  label?: string;
}) {
  const noun = NOUN[targetType];
  return hidden ? (
    <ConfirmDialog
      triggerLabel="숨김 해제"
      triggerAriaLabel={label ? `${noun} 숨김 해제: ${label}` : undefined}
      triggerClassName="rounded border border-black/15 px-2 py-1 disabled:opacity-50 dark:border-white/20"
      title={`${noun} 숨김을 해제할까요?`}
      desc="다시 공개 화면에 표시되고, 작성자에게 알림이 갑니다."
      confirmLabel="숨김 해제"
      onConfirm={() => unhideTargetAction(targetType, targetId)}
    />
  ) : (
    <ConfirmDialog
      triggerLabel="숨김"
      triggerAriaLabel={label ? `${noun} 숨김: ${label}` : undefined}
      triggerClassName="rounded border border-red-300 px-2 py-1 text-red-600 disabled:opacity-50 dark:text-red-400"
      title={`이 ${noun}을 숨길까요?`}
      desc="공개 화면에서 가려지고, 작성자에게 알림이 갑니다. 걸려 있는 신고는 처리됨으로 바뀝니다. 언제든 숨김 해제할 수 있습니다."
      confirmLabel="숨김"
      confirmClassName="bg-red-600"
      onConfirm={() => hideTargetAction(targetType, targetId)}
    />
  );
}
