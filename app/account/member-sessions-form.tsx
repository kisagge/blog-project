"use client";
import { useActionState } from "react";
import type { FormState } from "@/lib/form-state";
import { logoutOtherMemberSessionsAction } from "./actions";

// 회원 세션 관리: 다른 기기·브라우저의 로그인을 모두 끊는다(이 기기는 유지). 공용 PC에 남긴 로그인 등.
export default function MemberSessionsForm() {
  const [state, action, pending] = useActionState<FormState>(
    logoutOtherMemberSessionsAction,
    undefined,
  );
  return (
    <section
      aria-labelledby="member-sessions-title"
      className="flex items-center justify-between gap-3 rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]"
    >
      <div className="min-w-0">
        <h2 id="member-sessions-title" className="font-medium">
          로그인한 기기
        </h2>
        <p id="member-sessions-hint" className="mt-0.5 text-sm text-zinc-500">
          다른 기기·브라우저의 로그인을 모두 끊습니다. 이 기기는 로그인 상태를
          유지합니다.
        </p>
        <p
          role="status"
          className="mt-1 text-sm text-green-700 dark:text-green-400"
        >
          {state?.done && "다른 기기의 로그인을 모두 종료했습니다."}
        </p>
        {state?.error && (
          <p role="alert" className="mt-1 text-sm text-red-600">
            {state.error}
          </p>
        )}
      </div>
      <form action={action} className="shrink-0">
        <button
          type="submit"
          disabled={pending}
          aria-describedby="member-sessions-hint"
          className="rounded border border-red-300 px-3 py-1.5 text-sm text-red-600 disabled:opacity-50 dark:text-red-400"
        >
          {pending ? "처리 중…" : "다른 모든 기기에서 로그아웃"}
        </button>
      </form>
    </section>
  );
}
