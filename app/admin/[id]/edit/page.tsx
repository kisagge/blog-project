import { verifySession } from "@/lib/dal";
import Link from "next/link";
import { notFound } from "next/navigation";
import FeedForm from "@/app/admin/feed-form";
import { updateFeed } from "@/app/admin/feed-actions";
import { getFeedById } from "@/lib/feeds";
import { listSeries } from "@/lib/series";
import { countRevisions } from "@/lib/revisions";
import type { Visibility } from "@/lib/visibility";
import { toKstWallClock } from "@/lib/kst";

export default async function EditFeedPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await verifySession(); // 레이아웃 가드는 페이지 렌더를 막지 못한다 — 데이터 조회 전에 직접(admin-guard.test)
  const { id } = await params;
  const [feed, series, revisionCount] = await Promise.all([
    getFeedById(id),
    listSeries(),
    countRevisions(id),
  ]);
  if (!feed) notFound();

  const action = updateFeed.bind(null, feed.id);
  return (
    <section>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-semibold tracking-tight">글 수정</h1>
        <div className="flex items-center gap-2">
          <Link
            href={`/admin/${feed.id}/revisions`}
            className="rounded border border-black/15 px-3 py-1.5 text-sm dark:border-white/20"
          >
            수정 이력 ({revisionCount})
          </Link>
          <Link
            href={`/admin/${feed.id}/preview`}
            className="rounded border border-black/15 px-3 py-1.5 text-sm dark:border-white/20"
          >
            미리보기
          </Link>
        </div>
      </div>
      <FeedForm
        action={action}
        seriesOptions={series.map((s) => ({ id: s.id, title: s.title }))}
        submitLabel="수정"
        release={
          // 발행 전(예약·초안) 관리자 글만 — 예약 변경·취소·바로 게시
          feed.status === "draft" && !feed.authorId
            ? {
                scheduledAt: feed.scheduledAt
                  ? toKstWallClock(feed.scheduledAt)
                  : null,
              }
            : undefined
        }
        defaultValues={{
          title: feed.title,
          slug: feed.slug,
          summary: feed.summary,
          content: feed.content,
          visibility: feed.visibility as Visibility,
          tags: feed.feedTags.map((ft) => ft.tag.name).join(", "),
          seriesId: feed.seriesId,
        }}
      />
    </section>
  );
}
