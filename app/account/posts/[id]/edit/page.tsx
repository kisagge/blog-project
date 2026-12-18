import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { getSession } from "@/lib/dal";
import { getMyPost, HIDDEN_POST_ERROR } from "@/lib/member-posts";
import PostEditor from "../../post-editor";
import { signinHref } from "@/lib/next-path";
import UnpublishPostButton from "../../unpublish-post-button";

export const metadata = { title: "글 수정" };

export default async function EditPostPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await getSession();
  if (session?.role !== "member")
    redirect(signinHref(`/account/posts/${encodeURIComponent(id)}/edit`));
  const post = await getMyPost(session.userId, id);
  if (!post) notFound();

  const isDraft = post.status === "draft";
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-6 py-16">
      <div>
        <Link
          href="/account/posts"
          className="text-sm text-zinc-500 hover:underline"
        >
          ← 내 글
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">
          {isDraft ? "임시저장 글 수정" : "글 수정"}
        </h1>
        {isDraft && (
          <p className="mt-1 text-sm text-zinc-500">
            게시하면 회원에게 공개되고 임시저장에서 사라집니다.
          </p>
        )}
        {!isDraft && !post.hiddenAt && (
          // 게시한 글을 잠시 내리고 고치고 싶을 때(예전엔 삭제밖에 없어 댓글까지 사라졌다)
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
            <UnpublishPostButton id={post.id} title={post.title} />
          </div>
        )}
      </div>
      {post.hiddenAt ? (
        // 신고로 가려진 글은 수정할 수 없다(저장도 서버에서 거부) — 편집기 대신 이유를 안내.
        <p role="status" className="text-sm text-zinc-600 dark:text-zinc-300">
          {HIDDEN_POST_ERROR}
        </p>
      ) : (
        <PostEditor
          post={{
            id: post.id,
            title: post.title,
            content: post.content,
            status: post.status,
            tags: post.feedTags.map((ft) => ft.tag.name).join(", "),
          }}
        />
      )}
    </main>
  );
}
