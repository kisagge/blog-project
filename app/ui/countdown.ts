"use client";
import { useEffect, useState } from "react";

// 인증 코드 만료까지 남은 시간(ms) — 1초마다 갱신. 재설정·가입 인증 화면 공용.
export function useCountdown(expiresAtMs: number) {
  const [remaining, setRemaining] = useState(() =>
    Math.max(0, expiresAtMs - Date.now()),
  );
  useEffect(() => {
    const id = setInterval(
      () => setRemaining(Math.max(0, expiresAtMs - Date.now())),
      1000,
    );
    return () => clearInterval(id);
  }, [expiresAtMs]);
  return remaining;
}

// 남은 시간 "mm:ss".
export function formatCountdown(ms: number) {
  const s = Math.ceil(ms / 1000);
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}
