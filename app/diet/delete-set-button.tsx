"use client";
import { useTransition } from "react";
import { deleteSetAction } from "./actions";

// 세트 지우기(확인 창 없이 — 잘못 넣은 세트를 바로 지우고 다시 넣는 일이 잦아서). 지운 뒤 운동 제목으로 포커스.
export default function DeleteSetButton({
  id,
  date,
  label,
}: {
  id: string;
  date: string;
  label: string;
}) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      aria-label={`${label} 지우기`}
      onClick={() =>
        start(async () => {
          await deleteSetAction(id, date);
          document.getElementById("workout-title")?.focus();
        })
      }
      className="text-red-600 hover:underline disabled:opacity-50 dark:text-red-400"
    >
      지우기
    </button>
  );
}
