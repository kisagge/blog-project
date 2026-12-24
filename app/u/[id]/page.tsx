import { notFound } from "next/navigation";
import Link from "next/link";
import { getViewerRole, getMemberSession } from "@/lib/dal";
import { getMemberProfile } from "@/lib/users";
import { listMemberPosts } from "@/lib/member-posts";
import { getCommentsByUser } from "@/lib/comments";
import { getFollowCounts, isFollowing } from "@/lib/follows";
import MemberGate from "@/app/member-gate";
import Avatar from "@/app/avatar";
import FollowButton from "@/app/u/follow-button";
import MuteButton from "@/app/u/mute-button";
import { isMuted } from "@/lib/mutes";
import { guardPublicAccess } from "@/lib/site-config";
import { commentPermalink } from "@/lib/share";
import KstTime from "@/app/ui/kst-time";
import MemberPostList from "./member-post-list";
import ReportButton from "@/app/report/report-button";
import BlockButton from "@/app/u/block-button";
import { isBlocked } from "@/lib/blocks";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // 점검 중엔 레이아웃 가드보다 먼저 메타데이터가 만들어져 리다이렉트 응답에 제목·OG가 실렸다 → 여기서도 가드.
  await guardPublicAccess();
  const { id } = await params;
  // 회원공개 프로필이라 비회원에겐 닉네임을 제목으로도 노출하지 않음.
  // 크롤러는 항상 비회원(안내만 보임) → 색인 제외.
  const robots = { index: false };
  if ((await getViewerRole()) === "anon") return { title: "회원 전용", robots };
  const profile = await getMemberProfile(id);
  return {
    title: profile ? `${profile.nickname} 님의 프로필` : "찾을 수 없음",
    robots,
  };
}

export default async function MemberProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // 레이아웃 가드는 페이지 렌더를 막지 못한다(레이아웃·페이지 병렬 렌더 — 리다이렉트 응답에 본문이 실림) → 페이지에서도 가드.
  await guardPublicAccess();
  const { id } = await params;
  const role = await getViewerRole();

  // 회원 콘텐츠(회원공개)라 비회원은 안내.
  if (role === "anon") {
    return (
      <MemberGate
        title="회원만 볼 수 있는 프로필입니다"
        backHref="/community"
        backLabel="커뮤니티"
      />
    );
  }

  const profile = await getMemberProfile(id);
  if (!profile) notFound(); // 없음 또는 비회원(예약 admin)

  const session = await getMemberSession();
  const viewerId = session?.userId;
  const isOwn = viewerId === id;
  const [posts, comments, counts, viewerFollows, viewerMuted, viewerBlocked] =
    await Promise.all([
      listMemberPosts(id),
      getCommentsByUser(id, 20),
      getFollowCounts(id),
      viewerId && !isOwn ? isFollowing(viewerId, id) : Promise.resolve(false),
      viewerId && !isOwn ? isMuted(viewerId, id) : Promise.resolve(false),
      viewerId && !isOwn ? isBlocked(viewerId, id) : Promise.resolve(false),
    ]);

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-10 px-6 py-16">
      <header className="flex items-start gap-4">
        <Avatar src={profile.avatarUrl} nickname={profile.nickname} size={80} />
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">
            {profile.nickname}
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            가입 <KstTime value={profile.createdAt} />
          </p>
          <p className="mt-1 text-sm text-zinc-500">
            {/* 예전엔 수만 보이는 글자 — 누가 팔로우하는지 목록으로 */}
            <Link href={`/u/${id}/followers`} className="hover:underline">
              팔로워 {counts.followers.toLocaleString()}
            </Link>
            {" · "}
            <Link href={`/u/${id}/following`} className="hover:underline">
              팔로잉 {counts.following.toLocaleString()}
            </Link>
          </p>
          {isOwn && (
            // 내 프로필에서 바로 고칠 수 있게(예전엔 버튼이 남의 프로필에만 있어 막다른 화면)
            <Link
              href="/account"
              className="mt-3 inline-block rounded-full border border-black/15 px-3 py-1 text-sm hover:bg-black/[.03] dark:border-white/20 dark:hover:bg-white/[.05]"
            >
              프로필 수정
            </Link>
          )}
          {!isOwn && viewerId && (
            <div className="mt-3 flex flex-wrap items-start gap-2">
              {/* 차단 중엔 팔로우할 수 없다(차단하면 서로의 팔로우가 풀림) — 예전엔 차단 직후에도 "팔로잉"이 남았다.
                  key: 팔로우 상태가 바뀌어 다시 그려질 때 버튼 상태를 새 값으로 */}
              {!viewerBlocked && (
                <FollowButton
                  key={String(viewerFollows)}
                  targetId={id}
                  initialFollowing={viewerFollows}
                />
              )}
              <MuteButton
                targetId={id}
                nickname={profile.nickname}
                initialMuted={viewerMuted}
              />
              <BlockButton
                targetId={id}
                nickname={profile.nickname}
                initialBlocked={viewerBlocked}
              />
              {/* 닉네임·소개·사진이 문제일 때 — 관리자가 프로필을 초기화하거나 기각 */}
              <span className="self-center text-sm text-zinc-500">
                <ReportButton targetType="user" targetId={id} />
              </span>
            </div>
          )}
          {profile.bio && (
            <p className="mt-3 text-sm whitespace-pre-line text-zinc-600 dark:text-zinc-400">
              {profile.bio}
            </p>
          )}
        </div>
      </header>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          작성 글 ({posts.total})
        </h2>
        {posts.total === 0 ? (
          <p className="text-sm text-zinc-500">게시한 글이 없습니다.</p>
        ) : (
          // 첫 쪽만, 나머지는 더보기(예전엔 작성 글 전부를 한 번에)
          <MemberPostList
            authorId={id}
            initialItems={posts.items.map(({ id, slug, title, viewCount }) => ({
              id,
              slug,
              title,
              viewCount,
            }))}
            initialHasMore={posts.hasMore}
          />
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight">최근 댓글</h2>
        {comments.length === 0 ? (
          <p className="text-sm text-zinc-500">작성한 댓글이 없습니다.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-black/[.06] dark:divide-white/[.1]">
            {comments.map((c) => (
              <li key={c.id} className="py-2 text-sm">
                <Link
                  href={commentPermalink(c.feed.slug, c.id)}
                  className="group block"
                >
                  <span className="line-clamp-2 text-zinc-700 group-hover:underline dark:text-zinc-300">
                    {c.content}
                  </span>
                  <span className="mt-0.5 block text-xs text-zinc-500">
                    ‘{c.feed.title}’ · <KstTime value={c.createdAt} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
