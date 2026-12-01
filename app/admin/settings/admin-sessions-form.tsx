"use client";
import { useActionState } from "react";
import type { FormState } from "@/lib/form-state";
import { logoutOtherAdminSessionsAction } from "@/app/admin/site-actions";

// 관리자 세션 관리: 다른 기기의 관리자 로그인을 모두 종료(이 기기는 유지).
export default function AdminSessionsForm() {
  const [state, action, pending] = useActionState<FormState>(
    logoutOtherAdminSessionsAction,
    undefined,
  );
  return (
    <div className="mt-6 flex items-center justify-between gap-3 rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
      <div className="min-w-0">
        <p className="font-medium">관리자 세션</p>
        <p id="admin-sessions-hint" className="mt-0.5 text-sm text-zinc-500">
          다른 기기·브라우저의 관리자 로그인을 모두 끊습니다. 이 기기는 로그인
          상태를 유지합니다. 관리자 비밀번호나 인증 시크릿을 바꿔 배포해도 기존
          로그인은 모두 끊깁니다.
        </p>
        <p
          role="status"
          className="mt-1 text-sm text-green-700 dark:text-green-400"
        >
          {state?.done && "다른 기기의 관리자 로그인을 모두 종료했습니다."}
        </p>
      </div>
      <form action={action} className="shrink-0">
        <button
          type="submit"
          disabled={pending}
          aria-describedby="admin-sessions-hint"
          className="rounded border border-red-300 px-3 py-1.5 text-sm text-red-600 disabled:opacity-50 dark:text-red-400"
        >
          {pending ? "처리 중…" : "다른 모든 기기에서 로그아웃"}
        </button>
      </form>
    </div>
  );
}
