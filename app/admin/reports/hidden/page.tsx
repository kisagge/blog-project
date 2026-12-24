import { verifySession } from "@/lib/dal";
import Link from "next/link";
import { listHiddenTargets, countPendingReportTargets } from "@/lib/reports";
import ReportActionButtons from "../report-actions-buttons";
import ReportTabs from "../report-tabs";
import { targetHref } from "../helpers";
import KstTime from "@/app/ui/kst-time";
import AuthorName from "@/app/ui/author-name";

export const dynamic = "force-dynamic";

export default async function AdminHiddenReportsPage() {
  await verifySession(); // 레이아웃 가드는 페이지 렌더를 막지 못한다 — 데이터 조회 전에 직접(admin-guard.test)
  const [hidden, queueCount] = await Promise.all([
    listHiddenTargets(),
    countPendingReportTargets(),
  ]);

  return (
    <div>
      <h1 className="mb-4 text-xl font-semibold tracking-tight">
        신고 · 가려진 콘텐츠
      </h1>
      <ReportTabs
        active="hidden"
        queueCount={queueCount}
        hiddenCount={hidden.length}
      />
      {hidden.length === 0 ? (
        <p className="text-sm text-zinc-500">가려진 콘텐츠가 없습니다.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {hidden.map((h) => (
            <li
              key={`${h.targetType}:${h.targetId}`}
              className="rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-zinc-500">
                    {h.targetType === "comment" ? "댓글" : "글"} · 숨김{" "}
                    <KstTime value={h.hiddenAt} withTime />
                  </p>
                  <Link
                    href={targetHref(h.targetType, h.slug, h.targetId)}
                    className="mt-1 block truncate text-sm font-medium hover:underline"
                  >
                    {h.preview || "(내용 없음)"}
                  </Link>
                  <p className="mt-1 text-xs text-zinc-500">
                    작성자{" "}
                    <AuthorName id={h.authorId} name={h.authorNickname} link />
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <ReportActionButtons
                    targetType={h.targetType}
                    targetId={h.targetId}
                    label={h.preview}
                    kind="hidden"
                  />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
