import Link from "next/link";
import { getMemberSession } from "@/lib/dal";
import { FOLLOWING_PAGE_SIZE, getFollowingFeed } from "@/lib/follows";
import LoadMoreFeedList from "@/app/feed/(list)/load-more-feed-list";
import { toFeedCard } from "@/app/feed/(list)/feed-card";
import { loadFollowingFeeds } from "./actions";
import MemberGate from "@/app/member-gate";
import { guardPublicAccess } from "@/lib/site-config";

// 회원 전용(비회원·크롤러에겐 안내만) — 색인 제외.
export const metadata = { title: "팔로잉", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function FollowingPage() {
  // 레이아웃 가드는 페이지 렌더를 막지 못한다(레이아웃·페이지 병렬 렌더 — 리다이렉트 응답에 본문이 실림) → 페이지에서도 가드.
  await guardPublicAccess();
  const session = await getMemberSession();
  if (!session) {
    return (
      <MemberGate
        title="회원만 볼 수 있는 피드입니다"
        backHref="/community"
        backLabel="커뮤니티"
      />
    );
  }

  // 예전엔 20개에서 끝(더 볼 방법 없음) → 더보기로 이어서.
  const { items, hasMore } = await getFollowingFeed(
    session.userId,
    "member",
    0,
    FOLLOWING_PAGE_SIZE,
  );

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
      <h1 className="mb-8 text-2xl font-semibold tracking-tight">팔로잉</h1>
      <LoadMoreFeedList
        initialItems={items.map(toFeedCard)}
        initialHasMore={hasMore}
        load={loadFollowingFeeds}
        empty={
          <p className="text-zinc-500">
            아직 팔로우한 회원의 글이 없습니다.{" "}
            <Link href="/community" className="underline">
              커뮤니티에서 둘러보세요
            </Link>
            .
          </p>
        }
      />
    </main>
  );
}
