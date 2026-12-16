import { redirect } from "next/navigation";
import Link from "next/link";
import { getSession } from "@/lib/dal";
import { getNotificationPrefs } from "@/lib/notifications";
import NotificationPrefsForm from "./notification-prefs-form";
import PushToggle from "@/app/push-toggle";
import { signinHref } from "@/lib/next-path";

export const metadata = { title: "알림 설정" };

export default async function NotificationsPage() {
  const session = await getSession();
  if (session?.role !== "member")
    redirect(signinHref("/account/notifications"));
  const prefs = await getNotificationPrefs(session.userId);

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-6 py-16">
      <Link
        href="/notifications"
        className="text-sm text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
      >
        ← 알림
      </Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">알림 설정</h1>
        <p className="mt-1 text-sm text-zinc-500">
          받고 싶은 알림 종류를 선택하세요. 끄면 인앱·푸시 모두 받지 않습니다.
        </p>
      </div>
      <section
        aria-labelledby="push-heading"
        className="rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]"
      >
        <h2 id="push-heading" className="font-medium">
          이 기기 푸시 알림
        </h2>
        <p className="mt-0.5 mb-3 text-sm text-zinc-500">
          사이트를 닫아도 이 기기(브라우저)로 알림을 받습니다. 기기마다 따로
          켭니다.
        </p>
        {/* 예전엔 메뉴(드로어)에만 있어 알림 설정 화면에서는 켤 수 없었다 */}
        <PushToggle
          vapidKey={process.env.VAPID_PUBLIC_KEY}
          variant="settings"
        />
      </section>
      <NotificationPrefsForm prefs={prefs} />
    </main>
  );
}
