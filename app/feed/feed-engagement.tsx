import { getSession, getViewerRole } from "@/lib/dal";
import { getCommentActor } from "@/lib/comment-actor";
import {
  getFeedComments,
  linkedCommentThread,
  type CommentSort,
} from "@/lib/comments";
import { getLikeSummary } from "@/lib/likes";
import { getFeedReactionSummary } from "@/lib/feed-reactions";
import { getBookmarkStatus } from "@/lib/bookmarks";
import { getMutedIds } from "@/lib/mutes";
import LikeButton from "./like-button";
import BookmarkButton from "./bookmark-button";
import FeedReactions from "./feed-reactions";
import CommentSection from "./comments/comment-section";
import { FeedEventsProvider } from "./feed-events-context";
import { LoginPromptProvider } from "./login-prompt";
import { blockBetween, getBlockRelatedIds } from "@/lib/blocks";

export default async function FeedEngagement({
  feedId,
  slug,
  sort = "popular",
  highlightCommentId,
  authorId,
}: {
  feedId: string;
  slug: string;
  authorId?: string | null; // 회원 글이면 작성자 — 뷰어와 차단 관계면 댓글 입력창 대신 안내
  sort?: CommentSort;
  highlightCommentId?: string;
}) {
  const session = await getSession();
  const actor = await getCommentActor();
  const role = await getViewerRole(); // 상세 페이지가 이미 호출 → cache()로 추가 비용 0
  const isAdmin = session?.role === "admin";
  const canParticipate = !!actor;
  // 비회원(anon) 뷰어에겐 작성자 닉네임을 평문으로(막다른 프로필 링크 제거).
  const linkAuthors = role !== "anon";
  const memberId = session?.role === "member" ? session.userId : null;
  const [postBlock, blockedUserIds] = memberId
    ? await Promise.all([
        authorId ? blockBetween(memberId, authorId) : null,
        getBlockRelatedIds(memberId),
      ])
    : [null, []];
  const [page, like, reactions, bookmarked, mutedUserIds] = await Promise.all([
    getFeedComments(feedId, { sort, viewerUserId: actor?.userId }),
    getLikeSummary(feedId, actor?.userId),
    getFeedReactionSummary(feedId, actor?.userId),
    getBookmarkStatus(feedId, actor?.userId),
    // 숨기기는 회원 기능 — 회원 뷰어만 숨긴 회원의 댓글을 접는다.
    session?.role === "member" ? getMutedIds(session.userId) : [],
  ]);

  // 댓글 링크(?c=)가 첫 페이지 밖이면 그 스레드를 따로(목록 위 "링크로 연 댓글").
  const pinned = await linkedCommentThread(
    feedId,
    page.items,
    highlightCommentId,
    actor?.userId,
  );

  return (
    <section className="mt-10 border-t border-black/[.08] pt-6 dark:border-white/[.145]">
      {/* 댓글·좋아요가 피드 SSE 연결 1개를 공유 */}
      <FeedEventsProvider feedId={feedId}>
        {/* 비로그인 참여 시 로그인 안내 — 대화상자 1개를 좋아요·반응·저장·댓글이 공유 */}
        <LoginPromptProvider>
          <div className="flex flex-wrap items-center gap-2">
            <LikeButton
              feedId={feedId}
              slug={slug}
              initialCount={like.count}
              initialLiked={like.liked}
              canParticipate={canParticipate}
            />
            {/* 북마크는 회원 전용(저장 목록도 회원 전용) → admin에겐 미노출.
              개인 저장이라 SSE 무관(provider 안에 있어도 미사용). */}
            {!isAdmin && (
              <BookmarkButton
                feedId={feedId}
                slug={slug}
                initialBookmarked={bookmarked}
                canParticipate={canParticipate}
              />
            )}
          </div>
          {/* 글 이모지 리액션 — 좋아요/북마크 줄 아래. 글 SSE 연결을 공유. */}
          <FeedReactions
            feedId={feedId}
            slug={slug}
            initialReactions={reactions}
            canParticipate={canParticipate}
          />
          {/* 정렬 변경(URL) 시 새 초기 데이터로 다시 마운트 */}
          <CommentSection
            key={sort}
            feedId={feedId}
            slug={slug}
            sort={sort}
            canParticipate={canParticipate}
            actorUserId={actor?.userId}
            isAdmin={isAdmin}
            linkAuthors={linkAuthors}
            initialItems={page.items}
            initialTotal={page.total}
            initialHighlightId={highlightCommentId}
            initialPinned={pinned}
            mutedUserIds={mutedUserIds}
            postBlock={postBlock}
            postAuthorId={authorId}
            blockedUserIds={blockedUserIds}
          />
        </LoginPromptProvider>
      </FeedEventsProvider>
    </section>
  );
}
