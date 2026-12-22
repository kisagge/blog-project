"use client";
import { useActionState } from "react";
import type { FormState } from "@/lib/form-state";
import { setContactEmailAction } from "@/app/admin/site-actions";

// 문의 이메일 — 차단·거절된 회원이나 방문자가 연락할 곳(/contact, 로그인·가입 화면 안내, 거절 메일).
export default function ContactEmailForm({ initial }: { initial: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    setContactEmailAction,
    undefined,
  );
  const error = state?.errors?.email?.[0];
  const value = state?.values?.email ?? initial;
  return (
    <div className="mt-6 rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
      <label htmlFor="contact-email" className="font-medium">
        문의 이메일
      </label>
      <p id="contact-email-hint" className="mt-0.5 text-sm text-zinc-500">
        문의 화면(/contact)과 로그인·가입·점검 화면의 안내, 가입 거절 메일에
        보입니다. 비우면 모두 숨깁니다.
      </p>
      <form action={action} className="mt-3 flex flex-wrap gap-2">
        <input
          // 제출 뒤 React가 폼을 초기화하므로 결과(정리된 값·실패 시 입력값)로 다시 그린다.
          key={value}
          id="contact-email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={value}
          maxLength={254}
          aria-invalid={error ? true : undefined}
          aria-describedby={
            error
              ? "contact-email-hint contact-email-error"
              : "contact-email-hint"
          }
          className="min-w-0 flex-1 rounded border border-black/15 bg-transparent px-3 py-1.5 text-sm dark:border-white/20"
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
          id="contact-email-error"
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
