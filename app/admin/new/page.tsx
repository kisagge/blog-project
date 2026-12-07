import { verifySession } from "@/lib/dal";
import FeedForm from "@/app/admin/feed-form";
import { createFeed } from "@/app/admin/feed-actions";
import { listSeries } from "@/lib/series";

export default async function NewFeedPage() {
  await verifySession(); // 레이아웃 가드는 페이지 렌더를 막지 못한다 — 데이터 조회 전에 직접(admin-guard.test)
  const series = await listSeries();
  return (
    <section>
      <h1 className="mb-6 text-xl font-semibold tracking-tight">새 글</h1>
      <FeedForm
        action={createFeed}
        seriesOptions={series.map((s) => ({ id: s.id, title: s.title }))}
        submitLabel="작성"
        allowSchedule
      />
    </section>
  );
}
