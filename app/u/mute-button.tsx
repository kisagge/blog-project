"use client";
import { useId, useState, useTransition } from "react";
import { muteAction, unmuteAction } from "./mute-actions";

// 회원 숨기기 토글(프로필·내 계정 숨긴 회원 목록 공용). 결과는 role=status, 실패는 되돌리고 role=alert.
export default function MuteButton({
  targetId,
  nickname,
  initialMuted,
}: {
  targetId: string;
  nickname: string;
  initialMuted: boolean;
}) {
  const [muted, setMuted] = useState(initialMuted);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const descId = useId();

  function toggle() {
    const next = !muted;
    setMuted(next); // 낙관적 토글
    setError("");
    startTransition(async () => {
      const res = next
        ? await muteAction(targetId)
        : await unmuteAction(targetId);
      if ("error" in res) {
        setMuted(!next); // 실패 롤백
        setError(res.error);
        return;
      }
      setMuted(res.muted);
      setMessage(
        res.muted
          ? `${nickname}님을 숨겼습니다.`
          : `${nickname}님 숨김을 해제했습니다.`,
      );
    });
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        onClick={toggle}
        disabled={pending}
        // 눌림 상태(aria-pressed)는 두지 않는다 — 이름이 상태를 말해("숨김 해제") "숨김 해제, 눌림"처럼 모순됐다.
        aria-describedby={descId}
        className="w-fit rounded-full border border-black/15 px-4 py-1.5 text-sm font-medium disabled:opacity-50 dark:border-white/20"
      >
        {muted ? "숨김 해제" : "숨기기"}
      </button>
      <span id={descId} className="sr-only">
        숨기면 이 회원의 댓글·글·알림이 내 화면에 보이지 않습니다. 상대는 알 수
        없습니다.
      </span>
      <span role="status" className="text-xs text-zinc-500">
        {message}
      </span>
      {error && (
        <span role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </span>
      )}
    </span>
  );
}
