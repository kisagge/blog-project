import { redirect } from "next/navigation";
import Link from "next/link";
import { getSession } from "@/lib/dal";
import { listMyDrafts, listMyPosts, DRAFT_LIMIT } from "@/lib/member-posts";
import AccountTabs from "../account-tabs";
import DeletePostButton from "./delete-post-button";
import { signinHref } from "@/lib/next-path";
import UnpublishPostButton from "./unpublish-post-button";

export const metadata = { title: "내 글" };

export default async function MyPostsPage() {
  const session = await getSession();
  if (session?.role !== "member") redirect(signinHref("/account/posts"));
  const [drafts, posts] = await Promise.all([
    listMyDrafts(session.userId),
    listMyPosts(session.userId),
  ]);

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">내 계정</h1>
      <AccountTabs active="posts" />

      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold tracking-tight">내 글</h2>
          <Link
            href="/account/posts/new"
            className="bg-foreground text-background rounded-full px-4 py-2 text-sm font-medium"
          >
            글쓰기
          </Link>
        </div>

        <h3 className="text-sm font-medium text-zinc-500">
          임시저장 {drafts.length}/{DRAFT_LIMIT}
        </h3>
        {drafts.length === 0 ? (
          <p className="text-sm text-zinc-500">임시저장한 글이 없습니다.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {drafts.map((d) => (
              <li
                key={d.id}
                className="flex items-center justify-between gap-3 rounded border border-black/[.08] px-3 py-2 dark:border-white/[.145]"
              >
                <span className="min-w-0 flex-1 truncate text-sm">
                  {d.title}
                </span>
                <span className="flex shrink-0 gap-2 text-sm">
                  <Link
                    href={`/account/posts/${d.id}/edit`}
                    aria-label={`‘${d.title}’ 수정`}
                    className="text-zinc-600 hover:underline dark:text-zinc-300"
                  >
                    수정
                  </Link>
                  <DeletePostButton id={d.id} title={d.title} kind="draft" />
                </span>
              </li>
            ))}
          </ul>
        )}

        <h3 className="mt-2 text-sm font-medium text-zinc-500">회원공개</h3>
        {posts.length === 0 ? (
          <p className="text-sm text-zinc-500">게시한 글이 없습니다.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {posts.map((p) => (
              <li
                key={p.id}
                className="flex items-center justify-between gap-3 rounded border border-black/[.08] px-3 py-2 dark:border-white/[.145]"
              >
                {p.hiddenAt ? (
                  // 신고로 가려진 글은 상세를 작성자도 열 수 없고 수정도 막혀 있다 — 링크 대신 상태와 이유를 보인다.
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="block truncate text-zinc-500">
                      {p.title}
                    </span>
                    <span className="text-xs text-zinc-500">
                      신고 검토로 가려져 다른 회원에게 보이지 않아요. 관리자가
                      해제하면 다시 보입니다.
                    </span>
                  </span>
                ) : (
                  <Link
                    href={`/feed/${p.slug}`}
                    className="min-w-0 flex-1 truncate text-sm hover:underline"
                  >
                    {p.title}
                  </Link>
                )}
                <span className="flex shrink-0 items-center gap-2 text-sm text-zinc-500">
                  {p.hiddenAt ? (
                    <span className="rounded bg-zinc-200 px-1.5 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                      가려짐
                    </span>
                  ) : (
                    <>
                      <span>조회 {p.viewCount.toLocaleString()}</span>
                      <Link
                        href={`/account/posts/${p.id}/edit`}
                        aria-label={`‘${p.title}’ 수정`}
                        className="text-zinc-600 hover:underline dark:text-zinc-300"
                      >
                        수정
                      </Link>
                      {/* 목록에서 바로 내리기(예전엔 글 상세에만 있었다) */}
                      <UnpublishPostButton id={p.id} title={p.title} />
                    </>
                  )}
                  <DeletePostButton id={p.id} title={p.title} kind="post" />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
