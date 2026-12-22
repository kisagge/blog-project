import { verifySession } from "@/lib/dal";
import { logout } from "@/app/actions/auth";
import { countPendingReportTargets } from "@/lib/reports";
import { countUsersByStatus } from "@/lib/users";
import AdminNav from "./admin-nav";

export const metadata = { title: "관리자" };

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await verifySession(); // 미인증 시 /login redirect
  const [pendingReports, pendingMembers] = await Promise.all([
    countPendingReportTargets(),
    countUsersByStatus("pending"),
  ]);

  return (
    <div className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
      <div className="mb-8 flex items-start justify-between gap-4 border-b border-black/[.08] pb-4 dark:border-white/[.145]">
        <AdminNav
          pendingReports={pendingReports}
          pendingMembers={pendingMembers}
        />
        <form action={logout}>
          <button
            type="submit"
            className="text-sm whitespace-nowrap text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
          >
            로그아웃
          </button>
        </form>
      </div>
      {/* 관리자 페이지 본문 랜드마크(페이지들은 자체 main 없이 section만 렌더). */}
      <main>{children}</main>
    </div>
  );
}
