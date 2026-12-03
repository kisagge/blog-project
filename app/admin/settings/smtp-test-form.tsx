"use client";
import { useActionState } from "react";
import type { FormState } from "@/lib/form-state";
import FormField from "@/app/ui/form-field";
import { sendTestMailAction } from "@/app/admin/site-actions";

// 메일 발송 테스트: 받는 주소를 입력해 테스트 메일을 보낸다(성공은 role=status, 실패는 role=alert).
export default function SmtpTestForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(
    sendTestMailAction,
    undefined,
  );
  return (
    <form action={action} className="mt-3 flex flex-col gap-2">
      <FormField
        id="smtp-test-email"
        label="받는 주소"
        error={state?.errors?.email}
      >
        {(control) => (
          <input
            {...control}
            name="email"
            type="email"
            autoComplete="email"
            required
            defaultValue={state?.values?.email}
            className="rounded border border-black/15 bg-transparent px-3 py-1.5 text-sm dark:border-white/20"
          />
        )}
      </FormField>
      <button
        type="submit"
        disabled={pending}
        className="bg-foreground text-background w-fit rounded px-3 py-1.5 text-sm font-medium disabled:opacity-50"
      >
        {pending ? "보내는 중…" : "테스트 메일 보내기"}
      </button>
      {state?.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
      <p role="status" className="text-sm text-green-700 dark:text-green-400">
        {state?.done &&
          "테스트 메일을 보냈습니다. 받은편지함(스팸함 포함)을 확인하세요."}
      </p>
    </form>
  );
}
