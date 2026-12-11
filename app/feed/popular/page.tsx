import { getVisibleTopFeeds } from "@/lib/feeds";
import { getMemberSession, getViewerRole } from "@/lib/dal";
import { getMutedIds } from "@/lib/mutes";
import FeedCardList from "@/app/feed/(list)/feed-card-list";
import { guardPublicAccess } from "@/lib/site-config";

export const metadata = {
  title: "인기 글",
  description: "조회수가 높은 글 모아보기",
  alternates: { canonical: "/feed/popular" },
};

// 런타임 DB 조회.
export const dynamic = "force-dynamic";

export default async function PopularPage() {
  // 레이아웃 가드는 페이지 렌더를 막지 못한다(레이아웃·페이지 병렬 렌더 — 리다이렉트 응답에 본문이 실림) → 페이지에서도 가드.
  await guardPublicAccess();
  const [role, session] = await Promise.all([
    getViewerRole(),
    getMemberSession(),
  ]);
  // 회원 뷰어는 숨긴 회원의 글을 뺀다(커뮤니티·검색과 같은 기준).
  const muted = session ? await getMutedIds(session.userId) : [];
  const feeds = await getVisibleTopFeeds(role, 20, muted);

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
      <h1 className="mb-8 text-2xl font-semibold tracking-tight">인기 글</h1>
      {feeds.length === 0 ? (
        <p className="text-zinc-500">아직 인기 글이 없습니다.</p>
      ) : (
        <FeedCardList feeds={feeds} linkAuthors={role !== "anon"} />
      )}
    </main>
  );
}
