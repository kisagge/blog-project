"use client";
import { useActionState, useState, useTransition } from "react";
import { INPUT_CLASS } from "@/lib/ui";
import type { FormState } from "@/lib/form-state";
import { deleteWeightAction, saveWeightAction } from "./actions";

// 그날 체중(하루 하나): 저장하면 바꾸고, 있으면 지울 수 있다. 오류는 칸에 연결.
export default function WeightForm({
  date,
  kg,
}: {
  date: string;
  kg: number | null;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    saveWeightAction.bind(null, date),
    undefined,
  );
  const [deleting, startDelete] = useTransition();
  const [value, setValue] = useState(kg === null ? "" : String(kg));
  // 저장·지우기 뒤 서버 값이 바뀌면 칸도 맞춘다.
  const [lastKg, setLastKg] = useState(kg);
  if (kg !== lastKg) {
    setLastKg(kg);
    setValue(kg === null ? "" : String(kg));
  }
  const error = state?.errors?.kg?.[0];
  // 결과 안내(저장한 값·지움) — 같은 문구 반복이면 다시 읽히지 않아 값을 넣는다.
  const [announce, setAnnounce] = useState("");
  const [lastState, setLastState] = useState(state);
  if (state !== lastState) {
    setLastState(state);
    if (state?.done) setAnnounce(`체중 ${Number(value)}kg을 저장했습니다.`);
  }

  return (
    <form action={action} className="flex flex-col gap-1">
      <label htmlFor="weight-kg" className="text-sm font-medium">
        체중(kg)
      </label>
      <div className="flex items-center gap-2">
        <input
          id="weight-kg"
          name="kg"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          inputMode="decimal"
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "weight-kg-error" : undefined}
          className={`${INPUT_CLASS} w-28 focus:border-black/50 focus:shadow-none focus-visible:shadow-none dark:focus:border-white/50`}
        />
        <button
          type="submit"
          disabled={pending}
          className="bg-foreground text-background rounded-full px-4 py-2 text-sm font-medium disabled:opacity-50"
        >
          {pending ? "저장 중…" : "저장"}
        </button>
        {kg !== null && (
          <button
            type="button"
            disabled={deleting}
            onClick={() =>
              startDelete(async () => {
                await deleteWeightAction(date);
                setAnnounce("체중 기록을 지웠습니다.");
                document.getElementById("weight-kg")?.focus();
              })
            }
            className="rounded-full px-3 py-2 text-sm text-zinc-600 hover:bg-black/[.04] disabled:opacity-50 dark:text-zinc-300 dark:hover:bg-white/[.06]"
          >
            지우기
          </button>
        )}
      </div>
      {error && (
        <p
          id="weight-kg-error"
          role="alert"
          className="text-xs text-red-600 dark:text-red-400"
        >
          {error}
        </p>
      )}
      <p role="status" className="sr-only">
        {announce}
      </p>
    </form>
  );
}
