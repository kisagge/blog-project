"use client";
import ConfirmDialog from "@/app/confirm-dialog";
import {
  hideTargetAction,
  unhideTargetAction,
  dismissReportsAction,
  resetProfileAction,
} from "./actions";
import type { ReportTargetType } from "@/lib/report-reasons";

type Props = {
  targetType: ReportTargetType;
  targetId: string;
  kind: "pending" | "hidden";
  label?: string; // 목록에서 반복되는 버튼을 대상별로 구별하는 이름(미리보기 앞부분) — 화면 읽기 프로그램용
};

const OUTLINE =
  "rounded border border-black/15 px-2 py-1 text-xs disabled:opacity-50 dark:border-white/20";
const DANGER_OUTLINE =
  "rounded border border-red-300 px-2 py-1 text-xs text-red-600 dark:text-red-400 disabled:opacity-50";

/** 신고 큐 액션(숨김/기각) 또는 가려진 항목 액션(숨김 해제). 공용 ConfirmDialog 사용. */
export default function ReportActionButtons({
  targetType,
  targetId,
  kind,
  label,
}: Props) {
  const what = targetType === "comment" ? "댓글" : "글";
  const named = (action: string) =>
    label
      ? `‘${label.length > 30 ? `${label.slice(0, 30)}…` : label}’ ${action}`
      : undefined;

  // 프로필: 가릴 수 없어(닉네임이 모든 글·댓글에 보인다) 초기화하거나 기각한다.
  if (targetType === "user") {
    return (
      <>
        <ConfirmDialog
          triggerLabel="프로필 초기화"
          triggerAriaLabel={named("프로필 초기화")}
          triggerClassName={DANGER_OUTLINE}
          title="프로필을 초기화할까요?"
          desc="사진·소개를 지우고 닉네임을 임시 이름(회원 + 숫자·문자)으로 바꿉니다. 신고는 처리됨으로 바뀌고, 회원은 내 정보에서 다시 설정할 수 있습니다. 계속 문제가 되면 회원 상세에서 차단하세요."
          confirmLabel="초기화"
          confirmClassName="bg-red-600"
          onConfirm={() => resetProfileAction(targetId)}
        />
        <ConfirmDialog
          triggerLabel="기각"
          triggerAriaLabel={named("신고 기각")}
          triggerClassName={OUTLINE}
          title="신고를 기각할까요?"
          desc="프로필은 그대로 두고 신고만 기각 처리합니다."
          confirmLabel="기각"
          onConfirm={() => dismissReportsAction(targetType, targetId)}
        />
      </>
    );
  }

  if (kind === "hidden") {
    return (
      <ConfirmDialog
        triggerLabel="숨김 해제"
        triggerAriaLabel={named("숨김 해제")}
        triggerClassName={OUTLINE}
        title={`${what} 숨김을 해제할까요?`}
        desc="다시 공개 화면에 표시됩니다."
        confirmLabel="숨김 해제"
        onConfirm={() => unhideTargetAction(targetType, targetId)}
      />
    );
  }

  return (
    <>
      <ConfirmDialog
        triggerLabel="숨김"
        triggerAriaLabel={named("숨김")}
        triggerClassName={DANGER_OUTLINE}
        title={`${what}을 숨길까요?`}
        desc="공개 화면(목록·상세·프로필)에서 가려집니다. 신고는 처리됨으로 바뀌고, 언제든 숨김 해제할 수 있습니다."
        confirmLabel="숨김"
        confirmClassName="bg-red-600"
        onConfirm={() => hideTargetAction(targetType, targetId)}
      />
      <ConfirmDialog
        triggerLabel="기각"
        triggerAriaLabel={named("신고 기각")}
        triggerClassName={OUTLINE}
        title="신고를 기각할까요?"
        desc="콘텐츠는 그대로 두고 신고만 기각 처리합니다."
        confirmLabel="기각"
        onConfirm={() => dismissReportsAction(targetType, targetId)}
      />
    </>
  );
}
