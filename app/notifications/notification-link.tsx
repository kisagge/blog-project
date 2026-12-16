"use client";
import Link from "next/link";
import type { ReactNode } from "react";

// 알림 항목 링크. 안읽은 알림을 누르면 그 알림만 읽음 처리한다 — 바로 이어지는 페이지 이동에 요청이
// 끊기지 않게 keepalive fetch(실패해도 이동은 그대로, 알림은 안읽음으로 남을 뿐).
export default function NotificationLink({
  id,
  href,
  unread,
  children,
}: {
  id: string;
  href: string;
  unread: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="block hover:underline"
      onClick={() => {
        if (!unread) return;
        void fetch("/api/notifications/read", {
          method: "POST",
          keepalive: true,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id }),
        }).catch(() => {});
      }}
    >
      {children}
    </Link>
  );
}
