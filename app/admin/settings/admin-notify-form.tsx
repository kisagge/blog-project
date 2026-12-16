"use client";
import { useActionState } from "react";
import type { FormState } from "@/lib/form-state";
import { setAdminCommentNotifyAction } from "@/app/admin/site-actions";
import PushToggle from "@/app/push-toggle";

// 관리자 알림: 이 기기 푸시(가입 신청·신고·댓글을 휴대폰으로) + 관리자 글 댓글 알림 켜기/끄기.
// 가입 신청·신고 알림은 운영에 필요해 항상 받는다.
export default function AdminNotifyForm({
  initialOnComment,
  vapidKey,
}: {
  initialOnComment: boolean;
  vapidKey?: string;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    setAdminCommentNotifyAction,
    undefined,
  );
  const onComment = state?.values
    ? state.values.onComment === "on"
    : initialOnComment;
  return (
    <section
      aria-labelledby="admin-notify-heading"
      className="mt-6 rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]"
    >
      <h2 id="admin-notify-heading" className="font-medium">
        알림
      </h2>
      <p className="mt-0.5 text-sm text-zinc-500">
        가입 신청·신고 알림은 항상 받습니다. 이 기기에서 푸시로 받으려면 알림을
        켜세요.
      </p>
      <div className="mt-3">
        <PushToggle vapidKey={vapidKey} variant="settings" />
      </div>
      <form action={action} className="mt-4 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input
            // 저장 결과로 다시 그린다(제출 뒤 React가 폼을 초기화)
            key={String(onComment)}
            type="checkbox"
            name="onComment"
            defaultChecked={onComment}
          />
          내 글에 댓글이 달리면 알림
        </label>
        <button
          type="submit"
          disabled={pending}
          className="rounded border border-black/15 px-3 py-1.5 text-sm disabled:opacity-50 dark:border-white/20"
        >
          {pending ? "저장 중…" : "저장"}
        </button>
        <p role="status" className="text-sm text-green-700 dark:text-green-400">
          {state?.done && "저장했습니다."}
        </p>
      </form>
    </section>
  );
}
