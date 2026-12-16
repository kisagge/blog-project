import { redirect } from "next/navigation";
import { getSession } from "@/lib/dal";
import { isPublicBlocked } from "@/lib/site-config";
import { listSavedFeeds } from "@/lib/bookmarks";
import { toFeedCard } from "@/app/feed/(list)/feed-card";
import AccountTabs from "../account-tabs";
import SavedFeedList from "./saved-feed-list";
import { signinHref } from "@/lib/next-path";

export const metadata = { title: "저장한 글" };

export default async function SavedPage() {
  const session = await getSession();
  if (session?.role !== "member") redirect(signinHref("/account/saved"));
  // 계정 화면이지만 글 제목·요약을 보여 주는 콘텐츠 목록이라 점검 중엔 목록 대신 안내(더보기 액션도 막힘).
  // 리다이렉트가 아닌 이유: 계정 영역은 로딩 화면이 있어 리다이렉트가 307이 아닌 화면 안 이동이 된다
  // (app/loading-guard.test) — 계정 설정은 점검 중에도 열려 있어야 해 레이아웃 전체를 막을 수도 없다.
  const blocked = await isPublicBlocked();
  const saved = blocked ? null : await listSavedFeeds(session.userId);

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">내 계정</h1>
      <AccountTabs active="saved" />

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight">저장한 글</h2>
        {saved ? (
          <SavedFeedList
            initialItems={saved.items.map(toFeedCard)}
            initialHasMore={saved.hasMore}
          />
        ) : (
          <p className="text-sm text-zinc-500">
            사이트 점검 중에는 저장한 글을 볼 수 없습니다. 점검이 끝난 뒤 다시
            확인해 주세요.
          </p>
        )}
      </section>
    </main>
  );
}
