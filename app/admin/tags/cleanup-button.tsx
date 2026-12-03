"use client";
import { useActionState } from "react";
import {
  deleteUnusedTagsAction,
  type CleanupState,
} from "@/app/admin/tags/actions";

// 글 없는 태그 일괄 삭제(결과는 role=status).
export default function CleanupButton({ unused }: { unused: number }) {
  const [state, action, pending] = useActionState<CleanupState>(
    deleteUnusedTagsAction,
    undefined,
  );
  return (
    <form action={action} className="flex items-center gap-3 text-sm">
      <button
        type="submit"
        disabled={pending || unused === 0}
        className="rounded border border-black/15 px-3 py-1.5 disabled:opacity-50 dark:border-white/20"
      >
        {pending ? "정리 중…" : `글 없는 태그 ${unused}개 삭제`}
      </button>
      <p role="status" className="text-green-700 dark:text-green-400">
        {state?.done && `글 없는 태그 ${state.deleted}개를 삭제했습니다.`}
      </p>
    </form>
  );
}
