import { verifySession } from "@/lib/dal";
import Link from "next/link";
import { countFeeds } from "@/lib/feeds";
import { getPublicEnabled } from "@/lib/site-config";
import { countUsersByStatus } from "@/lib/users";
import { listFeatured } from "@/lib/df-characters";
import { countTodayVisitors } from "@/lib/views";
import { version } from "@/package.json";
import { countPendingReportTargets } from "@/lib/reports";

export const metadata = { title: "관리자" };

export default async function AdminDashboardPage() {
  await verifySession(); // 레이아웃 가드는 페이지 렌더를 막지 못한다 — 데이터 조회 전에 직접(admin-guard.test)
  const [
    feeds,
    publicEnabled,
    pendingCount,
    memberCount,
    dfCharacters,
    todayVisitors,
    pendingReports,
  ] = await Promise.all([
    countFeeds(),
    getPublicEnabled(),
    countUsersByStatus("pending"),
    countUsersByStatus(["approved", "blocked"]),
    listFeatured(),
    countTodayVisitors(),
    countPendingReportTargets(),
  ]);

  return (
    <section>
      <div className="mb-6 flex items-baseline justify-between">
        <h1 className="text-xl font-semibold tracking-tight">대시보드</h1>
        <span className="text-xs text-zinc-500">v{version}</span>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Card
          href="/admin/feeds"
          label="글"
          value={`${feeds.total}`}
          sub={`공개 ${feeds.public} · 회원 ${feeds.members} · 비공개 ${feeds.private}`}
        />
        <Card
          href="/admin/members/pending"
          label="가입 대기"
          value={`${pendingCount}`}
          sub={pendingCount > 0 ? "승인 필요" : "없음"}
          highlight={pendingCount > 0}
        />
        <Card href="/admin/members" label="회원" value={`${memberCount}`} />
        <Card
          href="/admin/reports"
          label="미처리 신고"
          value={`${pendingReports}`}
          sub={pendingReports > 0 ? "처리 필요" : "없음"}
          highlight={pendingReports > 0}
        />
        <Card
          href="/admin/df"
          label="던파 캐릭터"
          value={`${dfCharacters.length}`}
          sub="쇼케이스"
        />
        <Card
          href="/admin/stats"
          label="오늘 방문자"
          value={`${todayVisitors}`}
          sub="순 방문 기준"
        />
        <Card
          href="/admin/settings"
          label="사이트"
          value={publicEnabled ? "공개" : "점검"}
          sub={publicEnabled ? "누구나 열람" : "관리자만"}
          highlight={!publicEnabled}
        />
      </div>
    </section>
  );
}

function Card({
  href,
  label,
  value,
  sub,
  highlight,
}: {
  href: string;
  label: string;
  value: string;
  sub?: string;
  highlight?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`flex flex-col gap-1 rounded-lg border p-4 transition-colors hover:bg-black/[.02] dark:hover:bg-white/[.03] ${
        highlight
          ? "border-red-300 dark:border-red-400/40"
          : "border-black/[.08] dark:border-white/[.145]"
      }`}
    >
      <span className="text-sm text-zinc-500">{label}</span>
      <span className="text-2xl font-semibold tracking-tight">{value}</span>
      {sub && <span className="text-xs text-zinc-500">{sub}</span>}
    </Link>
  );
}
