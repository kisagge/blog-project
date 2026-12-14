import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { getSession, getViewerRole } from "@/lib/dal";
import { hasAbout } from "@/lib/site-config";
import { hasVisibleSeries } from "@/lib/series";
import { countUnread, notificationRecipientId } from "@/lib/notifications";
import NavDrawer from "@/app/nav-drawer";
import NotificationBell from "@/app/notification-bell";
import SearchLink from "@/app/search-link";
import SiteVisitTracker from "@/app/site-visit-tracker";
import ServiceWorkerRegister from "@/app/service-worker-register";
import "./globals.css";
import { DEFAULT_THEME, THEME_ORDER, THEME_STORAGE_KEY } from "@/lib/theme";
import PrintTheme from "@/app/print-theme";

// 페인트 전에 data-theme를 확정해 깜빡임 방지(저장된 선택, 없거나 무효면 기본 테마). lib/theme 상수로 생성해
// 토글(theme-toggle)과 저장 키·허용값·기본값이 어긋나지 않게 한다.
const THEME_SCRIPT = `(function(){try{var c=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});if(${JSON.stringify(THEME_ORDER)}.indexOf(c)<0)c=${JSON.stringify(DEFAULT_THEME)};document.documentElement.setAttribute('data-theme',c);}catch(e){}})();`;

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://by-jang-blog.xyz"),
  title: { default: "BY Playground", template: "%s · BY Playground" },
  description: "생각과 기록을 남기는 개인 공간",
  alternates: {
    types: { "application/rss+xml": "/rss.xml" },
  },
  openGraph: {
    type: "website",
    siteName: "BY Playground",
    title: "BY Playground",
    description: "생각과 기록을 남기는 개인 공간",
    locale: "ko_KR",
  },
  twitter: { card: "summary_large_image" },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const session = await getSession();
  const navSession =
    session?.role === "member"
      ? { role: "member" as const, nickname: session.nickname }
      : session?.role === "admin"
        ? { role: "admin" as const }
        : null;
  const notifId = await notificationRecipientId();
  const unread = notifId ? await countUnread(notifId) : 0;
  const [showAbout, showSeries] = await Promise.all([
    hasAbout(),
    hasVisibleSeries(await getViewerRole()),
  ]);
  return (
    <html
      lang="ko"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        {/* 페인트 전에 data-theme 확정 → 다크모드 새로고침 깜빡임(FOUC) 방지.
            head에서 실행돼 body 도착·렌더보다 먼저 적용된다. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col">
        <ServiceWorkerRegister />
        <SiteVisitTracker />
        <a
          href="#main-content"
          className="bg-foreground text-background sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50 focus:rounded focus:px-4 focus:py-2 focus:text-sm"
        >
          본문으로 건너뛰기
        </a>
        <PrintTheme />
        <header className="border-b border-black/[.08] dark:border-white/[.145] print:hidden">
          <div className="mx-auto flex w-full max-w-3xl items-center gap-3 px-6 py-4">
            <NavDrawer
              session={navSession}
              vapidKey={process.env.VAPID_PUBLIC_KEY}
              hasAbout={showAbout}
              hasSeries={showSeries}
            />
            <Link href="/" className="text-lg font-semibold tracking-tight">
              BY Playground
            </Link>
            <div className="ml-auto flex items-center gap-3">
              <SearchLink />
              {notifId && (
                <NotificationBell
                  initialUnread={unread}
                  isMember={navSession?.role === "member"}
                />
              )}
              {!navSession && (
                <nav
                  aria-label="계정"
                  className="flex items-center gap-4 text-sm"
                >
                  <Link
                    href="/signin"
                    className="text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-50"
                  >
                    로그인
                  </Link>
                  <Link
                    href="/signup"
                    className="text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-50"
                  >
                    가입
                  </Link>
                </nav>
              )}
            </div>
          </div>
        </header>
        <div id="main-content" tabIndex={-1} className="flex flex-1 flex-col">
          {children}
        </div>
      </body>
    </html>
  );
}
