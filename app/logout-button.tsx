"use client";
import { logout } from "@/app/actions/auth";
import { unsubscribePush } from "@/app/actions/push";

// 이 브라우저의 푸시 구독 해제(서버 기록·브라우저 양쪽). 실패해도 로그아웃은 막지 않는다 — 남은 구독은
// 세션 버전·상태 검사(lib/push)가 다음 발송 때 거른다.
async function dropThisDevicePush() {
  try {
    if (!("serviceWorker" in navigator) || !navigator.serviceWorker) return;
    if (!("PushManager" in window)) return;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    await unsubscribePush(sub.endpoint); // 세션이 살아 있을 때(로그아웃 전에)
    await sub.unsubscribe();
  } catch {
    /* 무시 */
  }
}

// 로그아웃 — 쿠키만 지우면 공용 PC·남의 기기에 이 계정의 알림이 계속 떴다(구독이 남아서).
export default function LogoutButton() {
  return (
    <form
      action={async () => {
        await dropThisDevicePush();
        await logout();
      }}
    >
      <button
        type="submit"
        className="w-full rounded px-3 py-2 text-left text-zinc-600 hover:bg-black/[.04] dark:text-zinc-300 dark:hover:bg-white/[.06]"
      >
        로그아웃
      </button>
    </form>
  );
}
