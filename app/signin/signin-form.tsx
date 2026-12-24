"use client";
import { INPUT_CLASS, PRIMARY_BTN } from "@/lib/ui";
import { useActionState } from "react";
import Link from "next/link";
import { signin, type SigninState } from "./actions";
import TurnstileWidget from "@/app/turnstile-widget";

export default function SigninForm({
  siteKey,
  next,
}: {
  siteKey?: string;
  next?: string; // 로그인 뒤 돌아갈 경로(로그인 화면이 검사한 사이트 안 경로)
}) {
  const [state, action, pending] = useActionState<SigninState, FormData>(
    signin,
    undefined,
  );
  return (
    <form action={action} className="flex w-full max-w-sm flex-col gap-4">
      {next && <input type="hidden" name="next" value={next} />}
      <div className="flex flex-col gap-1">
        <label htmlFor="email" className="text-sm font-medium">
          이메일
        </label>
        <input
          // 실패 뒤 React가 폼을 비우므로 돌려받은 이메일로 다시 채운다(다시 입력하지 않게).
          key={state?.email ?? ""}
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={state?.email}
          aria-invalid={state?.error ? true : undefined}
          aria-describedby={state?.error ? "signin-error" : undefined}
          className={INPUT_CLASS}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="password" className="text-sm font-medium">
          비밀번호
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          aria-invalid={state?.error ? true : undefined}
          aria-describedby={state?.error ? "signin-error" : undefined}
          className={INPUT_CLASS}
        />
      </div>
      {state?.error && (
        <p
          id="signin-error"
          role="alert"
          className="text-sm text-red-600 dark:text-red-400"
        >
          {state.error}
        </p>
      )}
      <TurnstileWidget siteKey={siteKey} resetSignal={state} />
      <button type="submit" disabled={pending} className={PRIMARY_BTN}>
        {pending ? "확인 중…" : "로그인"}
      </button>
      <div className="flex items-center justify-between text-sm text-zinc-500">
        <Link href="/signup" className="underline">
          가입 신청
        </Link>
        <Link href="/forgot-password" className="underline">
          비밀번호를 잊으셨나요?
        </Link>
      </div>
    </form>
  );
}
