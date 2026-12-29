import { verifySession } from "@/lib/dal";
import { countUsersByStatus, listUsersByStatus } from "@/lib/users";
import { restoreRejectedAction } from "@/app/admin/member-actions";
import MemberTabs from "@/app/admin/member-tabs";
import KstTime from "@/app/ui/kst-time";

export const metadata = { title: "거절된 신청 · 관리자" };

// 거절된 신청은 지워지지 않고 쌓인다 — 최근 것만 그리고 전체 건수를 함께 보여 준다.
const SHOWN = 100;

// 거절된 가입 신청(사유·거절일). 예전엔 거절하면 다시 볼 곳이 없어 실수로 거절한 신청을 되돌릴 수 없었다.
// 신청자가 같은 이메일로 다시 신청해도 대기로 돌아온다(lib/users createPendingUser).
export default async function RejectedMembersPage() {
  await verifySession(); // 레이아웃 가드는 페이지 렌더를 막지 못한다 — 데이터 조회 전에 직접(admin-guard.test)
  const [rejected, rejectedCount, pendingCount, memberCount] =
    await Promise.all([
      listUsersByStatus("rejected", SHOWN),
      countUsersByStatus("rejected"),
      countUsersByStatus("pending"),
      countUsersByStatus(["approved", "blocked"]),
    ]);

  return (
    <section>
      <h1 className="mb-6 text-xl font-semibold tracking-tight">회원 관리</h1>
      <MemberTabs
        active="rejected"
        pendingCount={pendingCount}
        memberCount={memberCount}
        rejectedCount={rejectedCount}
      />
      {rejectedCount > rejected.length && (
        <p className="mb-3 text-sm text-zinc-600 dark:text-zinc-300">
          최근 {rejected.length}건만 보여 줍니다(전체{" "}
          {rejectedCount.toLocaleString()}건).
        </p>
      )}
      {rejected.length === 0 ? (
        <p className="text-sm text-zinc-500">거절된 신청이 없습니다.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-black/[.06] dark:divide-white/[.1]">
          {rejected.map((u) => (
            <li
              key={u.id}
              className="flex items-center justify-between gap-3 py-2 text-sm"
            >
              <span className="flex min-w-0 flex-col">
                <span className="truncate">
                  {u.nickname} · {u.email}
                </span>
                <span className="text-xs text-zinc-500">
                  신청 <KstTime value={u.createdAt} />
                  {u.rejectedAt && (
                    <>
                      {" · "}거절 <KstTime value={u.rejectedAt} />
                    </>
                  )}
                </span>
                {u.rejectionReason && (
                  <span className="mt-0.5 truncate text-xs text-amber-600 dark:text-amber-500">
                    사유: {u.rejectionReason}
                  </span>
                )}
              </span>
              <form action={restoreRejectedAction} className="shrink-0">
                <input type="hidden" name="id" value={u.id} />
                <button
                  aria-label={`대기로 되돌리기: ${u.nickname}`}
                  className="rounded border border-black/15 px-2 py-1 dark:border-white/20"
                >
                  대기로 되돌리기
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
