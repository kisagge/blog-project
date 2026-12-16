"use client";
import { useEffect, useState } from "react";
import { subscribePush, unsubscribePush } from "@/app/actions/push";

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const arr = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

const DENIED_MESSAGE =
  "브라우저에서 이 사이트의 알림이 차단돼 있습니다. 주소창의 사이트 설정(자물쇠 아이콘)에서 알림을 허용한 뒤 다시 눌러 주세요.";
const FAILED_MESSAGE = "알림을 켜지 못했습니다. 잠시 후 다시 시도해 주세요.";

// 이 기기 푸시 알림 켜기/끄기(회원·관리자). vapidKey 없거나 미지원 브라우저면 숨김.
// 예전엔 권한이 막혀 있거나 저장에 실패해도 아무 반응이 없어 왜 안 되는지 알 수 없었다 → 안내(role="alert").
// variant: "menu"(드로어 한 줄) | "settings"(설정 화면 — 버튼 모양).
export default function PushToggle({
  vapidKey,
  variant = "menu",
}: {
  vapidKey?: string;
  variant?: "menu" | "settings";
}) {
  const [supported, setSupported] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const ok =
      "serviceWorker" in navigator && "PushManager" in window && !!vapidKey;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupported(ok);
    if (!ok) return;
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => setSubscribed(!!sub))
      .catch(() => {});
  }, [vapidKey]);

  if (!supported) return null;

  async function enable() {
    setBusy(true);
    setMessage("");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        // "default"(창을 닫음)는 다시 물을 수 있어 조용히, "denied"는 브라우저 설정에서만 풀린다.
        if (perm === "denied") setMessage(DENIED_MESSAGE);
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey!),
      });
      const j = sub.toJSON();
      const saved =
        j.endpoint && j.keys?.p256dh && j.keys?.auth
          ? (
              await subscribePush({
                endpoint: j.endpoint,
                keys: { p256dh: j.keys.p256dh, auth: j.keys.auth },
              })
            ).ok
          : false;
      if (!saved) {
        // 서버가 거절(한도·형식)하면 브라우저 구독도 되돌린다 — 켜진 것처럼 보이지만 알림은 오지 않는 상태 방지.
        await sub.unsubscribe().catch(() => {});
        setMessage(FAILED_MESSAGE);
        return;
      }
      setSubscribed(true);
    } catch {
      setMessage(FAILED_MESSAGE);
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await unsubscribePush(sub.endpoint);
        await sub.unsubscribe();
      }
      setSubscribed(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={variant === "menu" ? "" : "flex flex-col items-start gap-2"}
    >
      <button
        type="button"
        onClick={subscribed ? disable : enable}
        disabled={busy}
        aria-pressed={subscribed}
        className={
          variant === "menu"
            ? "w-full rounded px-3 py-2 text-left text-zinc-600 hover:bg-black/[.04] disabled:opacity-50 dark:text-zinc-300 dark:hover:bg-white/[.06]"
            : "rounded-full border border-black/15 px-4 py-2 text-sm hover:bg-black/[.03] disabled:opacity-50 dark:border-white/20 dark:hover:bg-white/[.05]"
        }
      >
        <span aria-hidden>{subscribed ? "🔔" : "🔕"}</span>{" "}
        {subscribed ? "알림 끄기" : "알림 받기"}
      </button>
      {message && (
        <p
          role="alert"
          className={`text-sm text-red-600 dark:text-red-400 ${variant === "menu" ? "px-3 pb-2" : ""}`}
        >
          {message}
        </p>
      )}
    </div>
  );
}
