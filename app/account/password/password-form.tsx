"use client";
import { useActionState } from "react";
import { INPUT_CLASS, PRIMARY_BTN } from "@/lib/ui";
import { PASSWORD_HINT } from "@/lib/limits";
import FormField from "@/app/ui/form-field";
import { changePasswordAction, type PasswordState } from "./actions";

// 비밀번호 변경 폼: 현재 비밀번호 + 새 비밀번호·확인. 성공하면 React가 폼을 비우고 상태 메시지.
export default function PasswordForm({ email }: { email: string }) {
  const [state, action, pending] = useActionState<PasswordState, FormData>(
    changePasswordAction,
    undefined,
  );
  return (
    <form action={action} className="flex flex-col gap-5">
      {/* 비밀번호 관리자가 어느 계정의 비밀번호를 바꾸는지 알도록(화면·보조기기엔 숨김). */}
      <input
        type="email"
        name="username"
        autoComplete="username"
        value={email}
        readOnly
        hidden
      />
      <FormField
        id="password-current"
        label="현재 비밀번호"
        error={state?.errors?.current}
      >
        {(control) => (
          <input
            {...control}
            name="current"
            type="password"
            autoComplete="current-password"
            required
            className={INPUT_CLASS}
          />
        )}
      </FormField>
      <FormField
        id="password-new"
        label="새 비밀번호"
        hint={PASSWORD_HINT}
        error={state?.errors?.password}
      >
        {(control) => (
          <input
            {...control}
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            className={INPUT_CLASS}
          />
        )}
      </FormField>
      <FormField
        id="password-confirm"
        label="새 비밀번호 확인"
        error={state?.errors?.confirm}
      >
        {(control) => (
          <input
            {...control}
            name="confirm"
            type="password"
            autoComplete="new-password"
            required
            className={INPUT_CLASS}
          />
        )}
      </FormField>

      {state?.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
      <p role="status" className="text-sm text-green-700 dark:text-green-400">
        {state?.done &&
          "비밀번호를 변경했습니다. 다른 기기에서는 로그아웃되었습니다."}
      </p>
      <button type="submit" disabled={pending} className={PRIMARY_BTN}>
        {pending ? "변경 중…" : "비밀번호 변경"}
      </button>
    </form>
  );
}
