import { verifySession } from "@/lib/dal";
import Link from "next/link";
import {
  countPinnedFeeds,
  getAdminFeedsPage,
  isAdminFeedStatus,
  MAX_PINNED,
} from "@/lib/feeds";
import { DeleteFeedButton } from "@/app/admin/delete-feed-button";
import FeedVisibilityControl from "@/app/admin/feed-visibility-control";
import Pager, { parsePage } from "@/app/ui/pager";
import {
  cancelScheduleAction,
  pinFeedAction,
  publishNowAction,
} from "@/app/admin/feed-actions";
import { type Visibility } from "@/lib/visibility";
import KstTime from "@/app/ui/kst-time";
import FeedStatusFilter from "@/app/admin/feed-status-filter";

export const metadata = { title: "글 목록 · 관리자" };

export default async function AdminFeedsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; q?: string; status?: string }>;
}) {
  await verifySession(); // 레이아웃 가드는 페이지 렌더를 막지 못한다 — 데이터 조회 전에 직접(admin-guard.test)
  const sp = await searchParams;
  const page = parsePage(sp.page);
  const q = (sp.q ?? "").trim();
  const status = isAdminFeedStatus(sp.status) ? sp.status : undefined;
  const {
    items: feeds,
    total,
    pageSize,
  } = await getAdminFeedsPage(page, undefined, q, status);
  const pinnedCount = await countPinnedFeeds();

  return (
    <section>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-semibold tracking-tight">
          글 목록 ({total})
        </h1>
        <Link
          href="/admin/new"
          className="bg-foreground text-background rounded-full px-4 py-1.5 text-sm font-medium"
        >
          새 글
        </Link>
      </div>
      <form
        role="search"
        method="get"
        action="/admin/feeds"
        className="mb-6 flex items-center gap-2"
      >
        {status && <input type="hidden" name="status" value={status} />}
        <label htmlFor="feed-q" className="sr-only">
          글 검색
        </label>
        <input
          id="feed-q"
          name="q"
          type="search"
          defaultValue={q}
          placeholder="제목·슬러그 검색"
          aria-label="글 검색"
          className="min-w-0 flex-1 rounded-lg border border-black/15 bg-transparent px-4 py-2 text-sm outline-none focus:border-black/40 dark:border-white/20 dark:focus:border-white/50"
        />
        <button
          type="submit"
          className="rounded-lg border border-black/15 px-4 py-2 text-sm font-medium hover:bg-black/[.03] dark:border-white/20 dark:hover:bg-white/[.05]"
        >
          검색
        </button>
        {q && (
          <Link
            href="/admin/feeds"
            className="rounded-lg px-3 py-2 text-sm text-zinc-500 underline"
          >
            전체
          </Link>
        )}
      </form>
      <FeedStatusFilter current={status} q={q} />
      {feeds.length === 0 ? (
        <p className="text-zinc-500">
          {q || status ? (
            <>조건에 맞는 글이 없습니다.</>
          ) : (
            <>
              글이 없습니다.{" "}
              <Link href="/admin/new" className="underline">
                새 글 작성
              </Link>
            </>
          )}
        </p>
      ) : (
        <>
          {pinnedCount >= MAX_PINNED && (
            <p className="mb-2 text-sm text-zinc-600 dark:text-zinc-300">
              상단 고정 {pinnedCount}/{MAX_PINNED} — 새로 고정하려면 고정된 글
              하나를 먼저 해제하세요.
            </p>
          )}
          <ul className="flex flex-col divide-y divide-black/[.06] dark:divide-white/[.1]">
            {feeds.map((feed) => (
              <li
                key={feed.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
              >
                {/* 좁은 화면에선 제목 줄 아래로 버튼 줄 — 한 줄이면 버튼(초안은 5개)이 제목 칸을 0px까지 밀어냈다. */}
                <div className="min-w-0">
                  <p className="truncate font-medium">{feed.title}</p>
                  <p className="truncate text-sm text-zinc-500">/{feed.slug}</p>
                  {feed.pinnedAt && (
                    <p className="mt-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      📌 상단 고정
                    </p>
                  )}
                  {feed.status === "draft" &&
                    (feed.scheduledAt ? (
                      <p className="mt-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                        🕒 예약: <KstTime value={feed.scheduledAt} withTime />
                      </p>
                    ) : (
                      <p className="mt-0.5 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                        📝 초안(발행 안 함)
                      </p>
                    ))}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm sm:shrink-0">
                  {feed.status === "draft" && feed.scheduledAt && (
                    <form action={cancelScheduleAction}>
                      <input type="hidden" name="id" value={feed.id} />
                      <button
                        type="submit"
                        aria-label={`예약 취소: ${feed.title}`}
                        className="rounded border border-black/15 px-2 py-1 dark:border-white/20"
                      >
                        예약 취소
                      </button>
                    </form>
                  )}
                  {feed.status === "draft" && (
                    <form action={publishNowAction}>
                      <input type="hidden" name="id" value={feed.id} />
                      <button
                        type="submit"
                        aria-label={`지금 게시: ${feed.title}`}
                        className="rounded border border-amber-400 px-2 py-1 text-amber-700 dark:border-amber-400/50 dark:text-amber-300"
                      >
                        지금 게시
                      </button>
                    </form>
                  )}
                  {feed.status === "published" && (
                    <form action={pinFeedAction}>
                      <input type="hidden" name="id" value={feed.id} />
                      <input
                        type="hidden"
                        name="pin"
                        value={feed.pinnedAt ? "0" : "1"}
                      />
                      <button
                        type="submit"
                        disabled={!feed.pinnedAt && pinnedCount >= MAX_PINNED}
                        aria-label={`${feed.pinnedAt ? "고정 해제" : "상단 고정"}: ${feed.title}`}
                        title={
                          !feed.pinnedAt && pinnedCount >= MAX_PINNED
                            ? `상단 고정은 ${MAX_PINNED}개까지입니다`
                            : undefined
                        }
                        className="rounded border border-black/15 px-2 py-1 disabled:opacity-50 dark:border-white/20"
                      >
                        {feed.pinnedAt ? "고정 해제" : "상단 고정"}
                      </button>
                    </form>
                  )}
                  <FeedVisibilityControl
                    id={feed.id}
                    value={feed.visibility as Visibility}
                    title={feed.title}
                  />
                  <Link
                    href={`/admin/${feed.id}/preview`}
                    className="rounded border border-black/15 px-2 py-1 dark:border-white/20"
                  >
                    미리보기
                  </Link>
                  <Link
                    href={`/admin/${feed.id}/edit`}
                    className="rounded border border-black/15 px-2 py-1 dark:border-white/20"
                  >
                    수정
                  </Link>
                  <DeleteFeedButton id={feed.id} title={feed.title} />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      <Pager
        page={page}
        total={total}
        pageSize={pageSize}
        basePath="/admin/feeds"
        query={new URLSearchParams({
          ...(q && { q }),
          ...(status && { status }),
        }).toString()}
      />
    </section>
  );
}
