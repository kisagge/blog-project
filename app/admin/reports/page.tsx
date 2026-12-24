import { verifySession } from "@/lib/dal";
import Link from "next/link";
import { listReportQueue, countHiddenTargets } from "@/lib/reports";
import { REPORT_REASONS } from "@/lib/report-reasons";
import ReportActionButtons from "./report-actions-buttons";
import ReportTabs from "./report-tabs";
import { TARGET_LABEL, targetHref } from "./helpers";
import Avatar from "@/app/avatar";
import KstTime from "@/app/ui/kst-time";
import AuthorName from "@/app/ui/author-name";

export const dynamic = "force-dynamic";

export default async function AdminReportsPage() {
  await verifySession(); // 레이아웃 가드는 페이지 렌더를 막지 못한다 — 데이터 조회 전에 직접(admin-guard.test)
  const [queue, hiddenCount] = await Promise.all([
    listReportQueue(),
    countHiddenTargets(),
  ]);

  return (
    <div>
      <h1 className="mb-4 text-xl font-semibold tracking-tight">신고</h1>
      <ReportTabs
        active="queue"
        queueCount={queue.length}
        hiddenCount={hiddenCount}
      />
      {queue.length === 0 ? (
        <p className="text-sm text-zinc-500">처리할 신고가 없습니다.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {queue.map((q) => (
            <li
              key={`${q.targetType}:${q.targetId}`}
              className="rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-zinc-500">
                    {TARGET_LABEL[q.targetType]} · 신고 {q.reportCount}건 · 최초{" "}
                    <KstTime value={q.firstReportedAt} withTime />
                  </p>
                  {q.targetType === "user" ? (
                    // 프로필: 지금 사진·닉네임·소개(신고 대상 자체)
                    <div className="mt-1 flex items-start gap-2">
                      <Avatar
                        src={q.avatarUrl ?? null}
                        nickname={q.preview}
                        size={32}
                      />
                      <div className="min-w-0">
                        <Link
                          href={targetHref(q.targetType, q.slug, q.targetId)}
                          className="block truncate text-sm font-medium hover:underline"
                        >
                          {q.preview}
                        </Link>
                        {q.bio && (
                          <p className="mt-0.5 line-clamp-3 text-xs whitespace-pre-wrap text-zinc-600 dark:text-zinc-400">
                            {q.bio}
                          </p>
                        )}
                      </div>
                    </div>
                  ) : (
                    <Link
                      href={targetHref(q.targetType, q.slug, q.targetId)}
                      className="mt-1 block truncate text-sm font-medium hover:underline"
                    >
                      {q.preview || "(내용 없음)"}
                    </Link>
                  )}
                  {q.editedSinceReport && q.reportedText && (
                    // 신고 뒤 작성자가 고쳤다 — 지금 내용만 보고 기각하지 않게 신고 당시 내용을 함께 보여 준다.
                    <div
                      role="group"
                      aria-label="신고 당시 내용"
                      className="mt-2 rounded border-l-2 border-amber-500 bg-amber-50 px-2 py-1 text-xs dark:bg-amber-950/40"
                    >
                      <p className="font-medium text-amber-800 dark:text-amber-300">
                        신고 후 수정됨
                      </p>
                      <p className="mt-0.5 line-clamp-4 whitespace-pre-wrap text-zinc-700 dark:text-zinc-300">
                        {q.reportedText}
                      </p>
                    </div>
                  )}
                  {q.targetType !== "user" && (
                    <p className="mt-1 text-xs text-zinc-500">
                      작성자{" "}
                      <AuthorName
                        id={q.authorId}
                        name={q.authorNickname}
                        link
                      />
                    </p>
                  )}
                  {q.details.length > 0 && (
                    // 신고자가 적은 설명 — 사유 칩만으로는 판단 근거가 부족했다(누가 적었는지는 보이지 않음).
                    <details className="mt-2 text-xs">
                      <summary className="cursor-pointer text-zinc-600 dark:text-zinc-300">
                        신고자 설명 {q.details.length}개
                      </summary>
                      <ul className="mt-1 flex list-disc flex-col gap-1 pl-4 text-zinc-700 dark:text-zinc-300">
                        {q.details.map((d, i) => (
                          <li
                            key={i}
                            className="break-words whitespace-pre-wrap"
                          >
                            {d}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  <div className="mt-2 flex flex-wrap gap-1">
                    {q.reasons.map((r) => (
                      <span
                        key={r}
                        className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-700 dark:bg-red-900/40 dark:text-red-300"
                      >
                        {REPORT_REASONS[r]}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex shrink-0 gap-2">
                  <ReportActionButtons
                    targetType={q.targetType}
                    targetId={q.targetId}
                    label={q.preview}
                    kind="pending"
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
