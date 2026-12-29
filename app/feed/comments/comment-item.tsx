"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import ReportButton from "@/app/report/report-button";
import CommentBody from "./comment-body";
import CommentForm from "./comment-form";
import CommentLikeButton from "./comment-like-button";
import CommentReactions from "./comment-reactions";
import { editCommentAction } from "./comment-actions";
import { useCanReplyTo, useIsMuted } from "./muted-users";
import type { CommentNode } from "@/lib/comments";
import { COMMENT_MAX_LENGTH } from "@/lib/limits";
import KstTime from "@/app/ui/kst-time";
import AuthorName from "@/app/ui/author-name";

export default function CommentItem({
  node,
  feedId,
  slug,
  canParticipate,
  actorUserId,
  isAdmin,
  linkAuthors,
  isReply = false,
  highlightId,
  initialHighlightId,
  onRequestDelete,
  onCreatedReply,
  onEdited,
  onLoadMoreReplies,
}: {
  node: CommentNode;
  feedId: string;
  slug: string;
  canParticipate: boolean;
  actorUserId?: string;
  isAdmin: boolean;
  linkAuthors: boolean; // 비회원(anon) 뷰어에겐 false → 작성자 닉네임 평문(막다른 프로필 링크 제거).
  isReply?: boolean;
  highlightId?: string | null;
  initialHighlightId?: string;
  onRequestDelete: (id: string) => void;
  // 큰 스레드의 남은 답글 한 묶음 더 받기 — 새로 받은 첫 답글 id(포커스 옮길 곳)를 돌려준다.
  onLoadMoreReplies?: (
    parentId: string,
    cursor: string,
  ) => Promise<string | undefined>;
  onCreatedReply: (parentId: string, comment: CommentNode) => void;
  onEdited: (id: string, content: string) => void;
}) {
  const [replying, setReplying] = useState(false);
  // 알림 딥링크 대상이 이 댓글의 답글이면 처음부터 펼쳐서 보이게.
  const [repliesOpen, setRepliesOpen] = useState(
    () =>
      !!initialHighlightId &&
      node.replies.some((r) => r.id === initialHighlightId),
  );
  const gone = node.deleted || node.hidden; // 삭제·숨김이면 액션 비노출
  // 뷰어가 숨긴 회원의 댓글: 접어서 안내만(펼치면 그대로). 삭제·가려진 댓글은 기존 안내가 우선.
  const muted = useIsMuted(node.userId) && !gone;
  const canReply = useCanReplyTo(node.userId);
  const [revealed, setRevealed] = useState(false);
  const collapsed = muted && !revealed;
  const quiet = gone || collapsed; // 접힌 동안도 반응·답글·신고 비노출
  const canDelete =
    !gone && (isAdmin || (!!actorUserId && actorUserId === node.userId));
  // 수정은 작성자 본인만(관리자도 타인 댓글 본문은 수정 안 함).
  const canEdit = !gone && !!actorUserId && actorUserId === node.userId;
  // 전체 답글 수(큰 스레드는 앞 묶음만 받아 둔다 — 실시간 추가분이 더 많을 수도 있어 큰 쪽)
  const replyCount = Math.max(node.replyCount ?? 0, node.replies.length);
  const [loadingReplies, startReplies] = useTransition();
  // 더 받은 첫 답글로 포커스("답글 더 보기" 버튼이 사라져도 읽던 자리를 잃지 않게) — 그려진 뒤에.
  const focusReplyId = useRef<string | undefined>(undefined);
  useEffect(() => {
    const id = focusReplyId.current;
    const el = id && document.getElementById(`comment-${id}`);
    if (!el) return;
    focusReplyId.current = undefined;
    el.focus();
  });

  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(node.content);
  const [editError, setEditError] = useState<string>();
  const [savingEdit, startEdit] = useTransition();

  function openEdit() {
    setEditValue(node.content);
    setEditError(undefined);
    setEditing(true);
  }
  function saveEdit() {
    const v = editValue.trim();
    setEditError(undefined);
    if (!v) {
      setEditError("내용을 입력하세요.");
      return;
    }
    startEdit(async () => {
      const res = await editCommentAction(node.id, feedId, slug, v);
      if ("error" in res) {
        setEditError(res.error);
        return;
      }
      onEdited(node.id, v);
      setEditing(false);
    });
  }

  return (
    <li
      id={`comment-${node.id}`}
      tabIndex={-1}
      className={`${isReply ? "" : "border-b border-black/[.06] pb-3 dark:border-white/[.1]"} ${
        highlightId === node.id
          ? "-mx-2 rounded bg-amber-100/60 px-2 transition-colors dark:bg-amber-400/10"
          : ""
      }`}
    >
      <div className="flex items-center gap-2 text-sm">
        {node.deleted || node.hidden ? (
          <span className="font-medium">—</span>
        ) : collapsed ? (
          <span className="font-medium text-zinc-500">숨긴 회원</span>
        ) : (
          // 관리자 작성자는 공개 프로필이 없어 링크하지 않음.
          <AuthorName
            id={node.authorRole === "member" ? node.userId : null}
            name={node.nickname}
            link={!!linkAuthors}
            className="font-medium"
          />
        )}
        <KstTime
          value={node.createdAt}
          withTime
          className="text-xs text-zinc-500"
        />
        {node.edited && !quiet && (
          <span className="text-xs text-zinc-500">(수정됨)</span>
        )}
        {muted && revealed && (
          <button
            type="button"
            onClick={() => setRevealed(false)}
            aria-expanded="true"
            aria-label="숨긴 댓글 접기"
            className="text-xs text-zinc-500 underline hover:text-zinc-800 dark:hover:text-zinc-200"
          >
            접기
          </button>
        )}
      </div>
      {node.deleted ? (
        <p className="mt-1 text-sm text-zinc-500">삭제된 댓글입니다.</p>
      ) : node.hidden ? (
        <p className="mt-1 text-sm text-zinc-500">신고로 가려진 댓글입니다.</p>
      ) : collapsed ? (
        <p className="mt-1 text-sm text-zinc-500">
          숨긴 회원의 댓글입니다.{" "}
          <button
            type="button"
            onClick={() => setRevealed(true)}
            aria-expanded="false"
            aria-label="숨긴 댓글 보기"
            className="underline hover:text-zinc-800 dark:hover:text-zinc-200"
          >
            보기
          </button>
        </p>
      ) : editing ? (
        <div className="mt-1 flex flex-col gap-2">
          <textarea
            aria-label="댓글 수정"
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            maxLength={COMMENT_MAX_LENGTH}
            rows={3}
            className="w-full resize-none rounded-lg border border-black/15 bg-transparent p-2 text-sm outline-none focus:border-black/40 dark:border-white/20 dark:focus:border-white/50"
          />
          {editError && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {editError}
            </p>
          )}
          <div className="flex gap-2 text-xs">
            <button
              type="button"
              onClick={saveEdit}
              disabled={savingEdit || editValue.trim() === ""}
              className="bg-foreground text-background rounded px-3 py-1 font-medium disabled:opacity-50"
            >
              {savingEdit ? "저장 중…" : "저장"}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setEditError(undefined);
              }}
              className="rounded border border-black/15 px-3 py-1 dark:border-white/20"
            >
              취소
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-1">
          <CommentBody content={node.content} />
        </div>
      )}
      {!quiet && !editing && (
        <CommentReactions
          commentId={node.id}
          feedId={feedId}
          slug={slug}
          initialReactions={node.reactions}
          canParticipate={canParticipate}
        />
      )}
      <div
        className="mt-1 flex items-center gap-3 text-xs text-zinc-500"
        hidden={editing}
      >
        {!quiet && (
          <CommentLikeButton
            commentId={node.id}
            feedId={feedId}
            slug={slug}
            initialCount={node.likeCount}
            initialLiked={node.liked}
            canParticipate={canParticipate}
          />
        )}
        {!isReply && !quiet && canReply && (
          <button
            type="button"
            onClick={() => setReplying((v) => !v)}
            aria-expanded={replying}
            className="hover:text-zinc-800 dark:hover:text-zinc-200"
          >
            답글
          </button>
        )}
        {canEdit && (
          <button
            type="button"
            onClick={openEdit}
            className="hover:text-zinc-800 dark:hover:text-zinc-200"
          >
            수정
          </button>
        )}
        {canDelete && (
          <button
            type="button"
            onClick={() => onRequestDelete(node.id)}
            className="hover:text-red-600 dark:hover:text-red-400"
          >
            삭제
          </button>
        )}
        {/* 신고: 로그인 회원(관리자 제외)이 타인의 살아있는 '회원' 댓글에만(관리자 댓글 제외). */}
        {canParticipate &&
          !isAdmin &&
          !quiet &&
          node.authorRole === "member" &&
          !!actorUserId &&
          actorUserId !== node.userId && (
            <ReportButton targetType="comment" targetId={node.id} />
          )}
      </div>

      {replying && (
        <div className="mt-2">
          <CommentForm
            feedId={feedId}
            slug={slug}
            parentId={node.id}
            canParticipate={canParticipate}
            placeholder="답글을 입력하세요"
            onCreated={(reply) => {
              setRepliesOpen(true); // 답글 달면 펼쳐서 보이게
              onCreatedReply(node.id, reply);
              setReplying(false);
            }}
          />
        </div>
      )}

      {!isReply && replyCount > 0 && (
        <button
          type="button"
          onClick={() => setRepliesOpen((v) => !v)}
          className="mt-2 text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
        >
          {repliesOpen ? "답글 숨기기" : `답글 ${replyCount}개 보기`}
        </button>
      )}
      {!isReply && repliesOpen && replyCount > 0 && (
        <ul className="mt-3 flex flex-col gap-3 border-l border-black/[.06] pl-4 dark:border-white/[.1]">
          {node.replies.map((r) => (
            <CommentItem
              key={r.id}
              node={r}
              feedId={feedId}
              slug={slug}
              canParticipate={canParticipate}
              actorUserId={actorUserId}
              isAdmin={isAdmin}
              linkAuthors={linkAuthors}
              isReply
              highlightId={highlightId}
              initialHighlightId={initialHighlightId}
              onRequestDelete={onRequestDelete}
              onCreatedReply={onCreatedReply}
              onEdited={onEdited}
            />
          ))}
        </ul>
      )}
      {!isReply && repliesOpen && node.replyCursor && onLoadMoreReplies && (
        <button
          type="button"
          disabled={loadingReplies}
          onClick={() =>
            startReplies(async () => {
              // 받은 게 없거나(남은 답글이 그새 지워짐) 실패하면 버튼이 사라지거나 그대로라 — 상위 댓글로 포커스
              try {
                focusReplyId.current =
                  (await onLoadMoreReplies(node.id, node.replyCursor!)) ??
                  node.id;
              } catch {
                focusReplyId.current = node.id;
              }
            })
          }
          className="mt-2 ml-4 text-xs text-zinc-600 hover:text-zinc-900 disabled:opacity-50 dark:text-zinc-300 dark:hover:text-zinc-100"
        >
          {loadingReplies ? "불러오는 중…" : "답글 더 보기"}
        </button>
      )}
    </li>
  );
}
