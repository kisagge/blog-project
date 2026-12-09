"use client";
import { useActionState } from "react";
import type { FormState } from "@/lib/form-state";
import { setAdminNicknameAction } from "@/app/admin/site-actions";

// 관리자 닉네임(댓글 작성 시 표시). 회원이 쓰는 닉네임과 겹치면 칸 오류로 안내하고, 저장되면 정리된 모양으로 보여 준다.
export default function AdminNicknameForm({ initial }: { initial: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    setAdminNicknameAction,
    undefined,
  );
  const error = state?.errors?.nickname?.[0];
  const value = state?.values?.nickname ?? initial;
  return (
    <div className="mt-6 rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
      <label htmlFor="admin-nickname" className="font-medium">
        관리자 닉네임
      </label>
      <p id="admin-nickname-hint" className="mt-0.5 text-sm text-zinc-500">
        댓글 작성 시 표시되는 이름입니다.
      </p>
      <form action={action} className="mt-3 flex gap-2">
        <input
          // 제출 뒤 React가 폼을 초기화하므로 결과(정리된 값·실패 시 입력값)로 다시 그린다.
          key={value}
          id="admin-nickname"
          name="nickname"
          defaultValue={value}
          maxLength={20}
          aria-invalid={error ? true : undefined}
          aria-describedby={
            error
              ? "admin-nickname-hint admin-nickname-error"
              : "admin-nickname-hint"
          }
          className="rounded border border-black/15 bg-transparent px-3 py-1.5 text-sm dark:border-white/20"
        />
        <button
          type="submit"
          disabled={pending}
          className="bg-foreground text-background rounded px-3 py-1.5 text-sm font-medium disabled:opacity-50"
        >
          저장
        </button>
      </form>
      {error && (
        <p
          id="admin-nickname-error"
          role="alert"
          className="mt-2 text-sm text-red-600 dark:text-red-400"
        >
          {error}
        </p>
      )}
      <p
        role="status"
        className="mt-2 text-sm text-green-700 dark:text-green-400"
      >
        {state?.done && "저장했습니다."}
      </p>
    </div>
  );
}
