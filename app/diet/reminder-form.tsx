"use client";
import { startTransition, useActionState, useState } from "react";
import { INPUT_CLASS } from "@/lib/ui";
import type { FormState } from "@/lib/form-state";
import PushToggle from "@/app/push-toggle";
import { saveRemindersAction } from "./actions";
import SelectChevron from "./select-chevron";

type Reminder = { enabled: boolean; hour: number };
const FIELD = `${INPUT_CLASS} focus:border-black/50 focus:shadow-none focus-visible:shadow-none dark:focus:border-white/50`;
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h: number) =>
  h === 0
    ? "자정"
    : h < 12
      ? `오전 ${h}시`
      : h === 12
        ? "정오"
        : `오후 ${h - 12}시`;

// 기록 알림(관리자 개인용 웹 푸시): 체중·식단 각각 켜기와 시각. 정한 시각이 지났는데 오늘 기록이 없으면
// 하루 한 번 이 기기로(푸시를 켜 둔 기기만). 제출 이벤트에서 직접 불러 고른 값이 초기화되지 않게.
export default function ReminderForm({
  reminders,
  vapidKey,
}: {
  reminders: { weight: Reminder; meals: Reminder };
  vapidKey?: string;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    saveRemindersAction,
    undefined,
  );
  const [v, setV] = useState(reminders);
  const row = (kind: "weight" | "meals", label: string, what: string) => (
    <div className="flex flex-wrap items-center gap-3">
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name={`${kind}On`}
          checked={v[kind].enabled}
          onChange={(e) =>
            setV({ ...v, [kind]: { ...v[kind], enabled: e.target.checked } })
          }
          className="size-4"
        />
        {label}
      </label>
      <div className="flex items-center gap-2 text-sm">
        <label htmlFor={`${kind}-hour`} className="sr-only">
          {label} 시각
        </label>
        <div className="relative">
          <select
            id={`${kind}-hour`}
            name={`${kind}Hour`}
            value={v[kind].hour}
            onChange={(e) =>
              setV({
                ...v,
                [kind]: { ...v[kind], hour: Number(e.target.value) },
              })
            }
            className={`${FIELD} appearance-none py-1.5 pr-9`}
          >
            {HOURS.map((h) => (
              <option key={h} value={h}>
                {hourLabel(h)}
              </option>
            ))}
          </select>
          <SelectChevron />
        </div>
        <span className="text-zinc-600 dark:text-zinc-300">
          까지 {what} 없으면
        </span>
      </div>
    </div>
  );
  return (
    <div className="mt-3 flex flex-col gap-3">
      <PushToggle vapidKey={vapidKey} variant="settings" />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          startTransition(() => action(data));
        }}
        className="flex flex-col gap-3"
      >
        {row("weight", "체중 알림", "오늘 체중이")}
        {row("meals", "식단 알림", "오늘 식단 기록이")}
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="rounded-full border border-black/15 px-4 py-2 text-sm hover:bg-black/[.04] disabled:opacity-50 dark:border-white/20 dark:hover:bg-white/[.06]"
          >
            {pending ? "저장 중…" : "알림 설정 저장"}
          </button>
          <p role="status" className="text-sm text-zinc-600 dark:text-zinc-300">
            {state?.message ?? ""}
          </p>
        </div>
        {state?.error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {state.error}
          </p>
        )}
      </form>
    </div>
  );
}
