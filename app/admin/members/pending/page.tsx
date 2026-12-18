import { verifySession } from "@/lib/dal";
import { countUsersByStatus, listUsersByStatus } from "@/lib/users";
import {
  approveUserAction,
  approveUsersAction,
} from "@/app/admin/member-actions";
import { RejectUserButton } from "@/app/admin/reject-user-button";
import MemberTabs from "@/app/admin/member-tabs";
import KstTime from "@/app/ui/kst-time";
import SelectAll from "../select-all";

export const metadata = { title: "가입 대기 · 관리자" };

const BULK_FORM = "bulk-approve";

export default async function PendingMembersPage() {
  await verifySession(); // 레이아웃 가드는 페이지 렌더를 막지 못한다 — 데이터 조회 전에 직접(admin-guard.test)
  const [pending, memberCount, rejectedCount] = await Promise.all([
    listUsersByStatus("pending"),
    countUsersByStatus(["approved", "blocked"]),
    countUsersByStatus("rejected"),
  ]);

  return (
    <section>
      <h1 className="mb-6 text-xl font-semibold tracking-tight">회원 관리</h1>
      <MemberTabs
        active="pending"
        pendingCount={pending.length}
        memberCount={memberCount}
        rejectedCount={rejectedCount}
      />

      {pending.length === 0 ? (
        <p className="text-sm text-zinc-500">대기 중인 신청이 없습니다.</p>
      ) : (
        <>
          {/* 일괄 승인: 행마다 승인·거절 폼이 있어 폼을 겹칠 수 없으니, 선택 칸은 form 속성으로 이 폼에 묶는다 */}
          <form
            id={BULK_FORM}
            action={approveUsersAction}
            className="mb-3 flex items-center justify-between gap-3"
          >
            <SelectAll formId={BULK_FORM} name="ids" />
            <button
              type="submit"
              className="rounded border border-black/15 px-3 py-1.5 text-sm dark:border-white/20"
            >
              선택 승인
            </button>
          </form>
          <ul className="flex flex-col divide-y divide-black/[.06] dark:divide-white/[.1]">
            {pending.map((u) => (
              <li
                key={u.id}
                className="flex items-center justify-between gap-3 py-2 text-sm"
              >
                <span className="flex min-w-0 items-start gap-2">
                  <input
                    type="checkbox"
                    form={BULK_FORM}
                    name="ids"
                    value={u.id}
                    aria-label={`선택: ${u.nickname} · ${u.email}`}
                    className="mt-1"
                  />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">
                      {u.nickname} · {u.email}
                    </span>
                    <span className="text-xs text-zinc-500">
                      신청 <KstTime value={u.createdAt} withTime />
                    </span>
                    {u.rejectionReason && (
                      <span className="mt-0.5 truncate text-xs text-amber-600 dark:text-amber-500">
                        재신청 · 이전 거절 사유: {u.rejectionReason}
                      </span>
                    )}
                  </span>
                </span>
                <span className="flex shrink-0 gap-2">
                  <form action={approveUserAction}>
                    <input type="hidden" name="id" value={u.id} />
                    <button
                      aria-label={`승인: ${u.nickname}`}
                      className="rounded border border-black/15 px-2 py-1 dark:border-white/20"
                    >
                      승인
                    </button>
                  </form>
                  <RejectUserButton
                    id={u.id}
                    label={`${u.nickname} · ${u.email}`}
                  />
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
