import Link from "next/link";
import { verifySession } from "@/lib/dal";
import { listRecentComments } from "@/lib/admin-members";
import { commentPermalink } from "@/lib/share";
import AdminModerationButton from "@/app/feed/admin-moderation-button";
import KstTime from "@/app/ui/kst-time";
import Pager, { parsePage } from "@/app/ui/pager";

export const metadata = { title: "최근 댓글 · 관리자" };

// 목록에서 버튼을 구별할 짧은 이름(댓글 앞부분).
const excerpt = (s: string, n = 40) => (s.length > n ? `${s.slice(0, n)}…` : s);

const BADGE = {
  red: "shrink-0 rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-700 dark:bg-red-900/40 dark:text-red-300",
  zinc: "shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
};

// 사이트 전체 최근 댓글 — 신고를 기다리지 않고 새 댓글을 훑어 바로 숨긴다(작성자 알림은 신고 처리와 같음).
// 작성자는 관리자 회원 상세로(활동 요약·차단), 글 제목은 그 댓글 위치로.
export default async function AdminCommentsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  await verifySession(); // 레이아웃 가드는 페이지 렌더를 막지 못한다 — 데이터 조회 전에 직접(admin-guard.test)
  const page = parsePage((await searchParams).page);
  const { items, total, pageSize } = await listRecentComments(page);

  return (
    <section>
      <h1 className="mb-4 text-xl font-semibold tracking-tight">최근 댓글</h1>
      {items.length === 0 ? (
        <p className="text-sm text-zinc-500">아직 댓글이 없습니다.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-black/[.06] dark:divide-white/[.1]">
          {items.map((c) => (
            <li
              key={c.id}
              className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-3"
            >
              <div className="min-w-0">
                <p className="break-words whitespace-pre-wrap">
                  {c.deletedAt ? (
                    <span className="text-zinc-500">
                      (작성자가 삭제한 댓글) {excerpt(c.content, 120)}
                    </span>
                  ) : (
                    excerpt(c.content, 200)
                  )}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500">
                  {c.user.role === "member" ? (
                    <Link
                      href={`/admin/members/${c.user.id}`}
                      className="font-medium text-zinc-700 hover:underline dark:text-zinc-300"
                    >
                      {c.user.nickname}
                    </Link>
                  ) : (
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      {c.user.nickname}
                    </span>
                  )}
                  <span aria-hidden="true">·</span>
                  <KstTime value={c.createdAt} withTime />
                  <span aria-hidden="true">·</span>
                  <Link
                    href={commentPermalink(c.feed.slug, c.id)}
                    className="hover:underline"
                  >
                    {c.feed.title}
                  </Link>
                  {c.hiddenAt && <span className={BADGE.red}>숨김</span>}
                  {c.deletedAt && <span className={BADGE.zinc}>삭제됨</span>}
                </p>
              </div>
              {!c.deletedAt && c.user.role !== "admin" && (
                <div className="sm:shrink-0">
                  <AdminModerationButton
                    targetType="comment"
                    targetId={c.id}
                    hidden={!!c.hiddenAt}
                    label={excerpt(c.content)}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <Pager
        page={page}
        total={total}
        pageSize={pageSize}
        basePath="/admin/comments"
      />
    </section>
  );
}
