"use client";
import { useState } from "react";
import { FIELD_ERROR } from "@/lib/ui";
import ScheduleField from "@/app/admin/schedule-field";

type Mode = "schedule" | "draft" | "now";

const OPTIONS: { mode: Mode; label: string; hint: string }[] = [
  {
    mode: "schedule",
    label: "예약 발행",
    hint: "정한 시각에 자동으로 게시합니다.",
  },
  {
    mode: "draft",
    label: "초안으로 보관(예약 취소)",
    hint: "게시하지 않고 보관합니다. 나중에 다시 예약하거나 게시할 수 있습니다.",
  },
  { mode: "now", label: "저장하면서 바로 게시", hint: "저장 즉시 공개됩니다." },
];

// 발행 전(예약·초안) 관리자 글 편집의 "발행" 선택. 선택은 hidden release로, 예약 시각은
// ScheduleField의 hidden scheduledAt으로 보낸다(예약이 아니면 빈값). 기본값은 글의 현재 상태.
// scheduledAt: 현재 예약 시각(KST 벽시계 "YYYY-MM-DDTHH:MM") 또는 null(예약 없는 초안).
export default function ReleaseField({
  scheduledAt,
  error,
}: {
  scheduledAt: string | null;
  error?: string[];
}) {
  const [mode, setMode] = useState<Mode>(scheduledAt ? "schedule" : "draft");
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">발행</legend>
      <input type="hidden" name="release" value={mode} />
      {OPTIONS.map((o) => (
        <div key={o.mode} className="flex items-start gap-2 text-sm">
          <input
            type="radio"
            id={`release-${o.mode}`}
            name="release-choice"
            value={o.mode}
            checked={mode === o.mode}
            onChange={() => setMode(o.mode)}
            aria-describedby={`release-${o.mode}-hint`}
            className="mt-1"
          />
          <div>
            <label htmlFor={`release-${o.mode}`}>{o.label}</label>
            <p id={`release-${o.mode}-hint`} className="text-xs text-zinc-500">
              {o.hint}
            </p>
          </div>
        </div>
      ))}
      {mode === "schedule" ? (
        <ScheduleField initial={scheduledAt} fixed />
      ) : (
        <input type="hidden" name="scheduledAt" value="" />
      )}
      {error && (
        <p role="alert" className={FIELD_ERROR}>
          {error.join(" ")}
        </p>
      )}
    </fieldset>
  );
}
