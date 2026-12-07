"use client";
import Link from "next/link";
import { useActionState } from "react";
import { INPUT_CLASS, PRIMARY_BTN } from "@/lib/ui";
import { formatCountdown, useCountdown } from "@/app/ui/countdown";
import {
  resendSignupCode,
  verifySignupCodeAction,
  type SignupVerifyState,
} from "../actions";

// 가입 이메일 인증 코드 입력(남은 시간·재전송). 인증을 마치면 안내(role=status)만 남긴다.
export default function SignupVerifyForm({ expiresAt }: { expiresAt: string }) {
  const [state, action, pending] = useActionState<SignupVerifyState, FormData>(
    verifySignupCodeAction,
    undefined,
  );
  const remaining = useCountdown(new Date(expiresAt).getTime());
  const expired = remaining <= 0;

  if (state?.done)
    return (
      <div className="flex w-full max-w-sm flex-col items-center gap-4 text-center">
        <p role="status" className="text-sm">
          이메일 인증을 마쳤습니다. 관리자가 승인하면 로그인할 수 있고, 결과는
          메일로 알려 드립니다.
        </p>
        <Link href="/" className="text-sm text-zinc-500 underline">
          홈으로
        </Link>
      </div>
    );

  return (
    <div className="flex w-full max-w-sm flex-col gap-4">
      <form action={action} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <label htmlFor="signup-code" className="text-sm font-medium">
              인증 코드
            </label>
            <span
              className={`text-sm tabular-nums ${expired ? "text-red-600 dark:text-red-400" : "text-zinc-500"}`}
            >
              {expired ? "만료됨" : formatCountdown(remaining)}
            </span>
          </div>
          <input
            id="signup-code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="000000"
            aria-invalid={state?.error ? true : undefined}
            aria-describedby={state?.error ? "signup-code-error" : undefined}
            className={`${INPUT_CLASS} text-center text-lg tracking-[0.4em]`}
          />
        </div>
        {state?.error && (
          <p
            id="signup-code-error"
            role="alert"
            className="text-sm text-red-600 dark:text-red-400"
          >
            {state.error}
          </p>
        )}
        <button
          type="submit"
          disabled={pending || expired}
          className={PRIMARY_BTN}
        >
          {pending ? "확인 중…" : "확인"}
        </button>
      </form>
      <form action={resendSignupCode}>
        <button
          type="submit"
          className="w-full text-sm text-zinc-500 underline"
        >
          코드 재전송
        </button>
      </form>
    </div>
  );
}
