"use client";
import { useState } from "react";
import { DayPicker } from "react-day-picker";
import "react-day-picker/style.css";
import { formatKstWallClock, kstWallClockToUtc } from "@/lib/kst";

const pad = (n: number) => String(n).padStart(2, "0");
const fmtDate = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// "YYYY-MM-DDTHH:MM"(KST 벽시계) → 달력 선택값(그 날짜의 로컬 자정)·시각. 무효면 빈값.
function splitWallClock(s?: string | null): { date?: Date; time?: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})$/.exec(s ?? "");
  if (!m) return {};
  return { date: new Date(+m[1], +m[2] - 1, +m[3]), time: m[4] };
}

// 관리자 글 예약 발행 필드. 선택값을 "YYYY-MM-DDTHH:MM"(KST 벽시계)로
// hidden input(name="scheduledAt")에 직렬화. 미체크/미선택이면 빈값(=즉시 게시).
// - 작성 폼: 체크박스로 켜고 끔(기본 꺼짐)
// - 편집 폼(ReleaseField의 "예약 발행"): fixed로 체크박스 없이 항상 켜짐, initial로 기존 예약 시각을 채움
export default function ScheduleField({
  initial,
  fixed = false,
}: {
  initial?: string | null;
  fixed?: boolean;
} = {}) {
  const init = splitWallClock(initial);
  const [checked, setEnabled] = useState(false);
  const enabled = fixed || checked;
  const [date, setDate] = useState<Date | undefined>(init.date);
  const [time, setTime] = useState(init.time ?? "09:00");

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const value = enabled && date && time ? `${fmtDate(date)}T${time}` : "";
  // 과거 시각 경고(클라 판정 — server-only인 decideSchedule 대신 lib/kst만 사용).
  const at = value ? kstWallClockToUtc(value) : null;
  const isPast = !!at && at.getTime() <= new Date().getTime();

  return (
    <div className="flex flex-col gap-2">
      <input type="hidden" name="scheduledAt" value={value} />
      {!fixed && (
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          예약 발행 (미설정 시 즉시 게시)
        </label>
      )}
      {enabled && (
        <div className="flex flex-col gap-3 rounded-lg border border-black/10 p-3 text-sm dark:border-white/15">
          <DayPicker
            mode="single"
            selected={date}
            onSelect={setDate}
            defaultMonth={date}
            disabled={{ before: today }}
            aria-label="예약 발행 날짜"
          />
          <label className="flex items-center gap-2">
            시간 (KST)
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="rounded border border-black/15 bg-transparent px-2 py-1 dark:border-white/20"
            />
          </label>
          {!value ? (
            <p role="alert" className="text-amber-600">
              날짜를 선택하세요.
            </p>
          ) : isPast ? (
            <p role="alert" className="text-red-600 dark:text-red-400">
              ⚠ 과거 시각입니다 — 미래로 선택하세요.
            </p>
          ) : (
            <p className="text-zinc-500" aria-live="polite">
              📅 {formatKstWallClock(value)} 발행 예정
            </p>
          )}
        </div>
      )}
    </div>
  );
}
