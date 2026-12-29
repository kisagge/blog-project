"use client";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import type { CommentNode, CommentSort } from "@/lib/comments";
import { ToastViewport, useToast } from "@/app/toast";
import { prefersReducedMotion } from "@/lib/motion";
import { useFeedEvent } from "../feed-events-context";
import CommentForm from "./comment-form";
import CommentItem from "./comment-item";
import { MutedUsersProvider, ReplyBlockProvider } from "./muted-users";
import {
  applyCreated,
  applyDeleted,
  applyEdited,
  applyLikeCount,
  applyReaction,
  appendLoaded,
  applyBoth,
  unpinIfLoaded,
  applyMoreReplies,
  keepLoadedReplies,
  type PinnedTree,
} from "./merge";
import {
  deleteCommentAction,
  loadMoreCommentsAction,
  loadMoreRepliesAction,
  resyncCommentsAction,
} from "./comment-actions";

export default function CommentSection({
  feedId,
  slug,
  sort,
  canParticipate,
  actorUserId,
  isAdmin,
  linkAuthors,
  initialItems,
  initialTotal,
  initialHighlightId,
  initialPinned,
  mutedUserIds = [],
  postBlock = null,
  postAuthorId,
  blockedUserIds = [],
}: {
  feedId: string;
  slug: string;
  sort: CommentSort;
  canParticipate: boolean;
  actorUserId?: string;
  isAdmin: boolean;
  linkAuthors: boolean;
  initialItems: CommentNode[];
  initialTotal: number;
  initialHighlightId?: string;
  // 댓글 링크(?c=)가 첫 페이지 밖일 때 서버가 따로 불러온 그 스레드(목록 위 "링크로 연 댓글")
  initialPinned?: CommentNode | null;
  mutedUserIds?: string[]; // 뷰어가 숨긴 회원 — 그 댓글은 접어서 표시
  // 뷰어와 글 작성자의 차단 관계(lib/blocks): 입력창 대신 안내(by-me는 해제 방법, by-them은 일반 문구)
  postBlock?: "by-me" | "by-them" | null;
  postAuthorId?: string | null;
  blockedUserIds?: string[]; // 뷰어와 차단 관계인 회원 — 그 댓글엔 답글 버튼 없음
}) {
  // items + total + 고정 스레드를 한 상태로 묶어 merge 헬퍼(낙관적·SSE 공용)가 원자적으로 갱신.
  // 처음부터 목록에 있는 스레드의 링크 사본이면 합쳐서 한 번만 그린다(같은 요소 id 중복 방지).
  const [tree, setTree] = useState<PinnedTree>(() =>
    unpinIfLoaded({
      items: initialItems,
      total: initialTotal,
      pinned: initialPinned ? [initialPinned] : [],
    }),
  );
  const { items, total, pinned } = tree;
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [loadingMore, startMore] = useTransition();
  const [, startDelete] = useTransition();
  // 알림 딥링크(?c=)로 들어오면 마운트 시 해당 댓글로 스크롤·하이라이트.
  const pendingScroll = useRef<string | null>(initialHighlightId ?? null);
  const { toasts, show } = useToast();

  const confirmRef = useRef<HTMLDialogElement>(null);
  const deleteIdRef = useRef<string | null>(null);

  const hasMore = items.length < total;

  useEffect(() => {
    const id = pendingScroll.current;
    if (!id) return;
    pendingScroll.current = null;
    requestAnimationFrame(() => {
      const el = document.getElementById(`comment-${id}`);
      if (el) {
        el.scrollIntoView({
          behavior: prefersReducedMotion() ? "auto" : "smooth",
          block: "center",
        });
        setHighlightId(id);
      } else {
        // 삭제됐거나(답글 없는 댓글 hard delete) 현재 페이지에 없는 댓글로의 딥링크.
        show("삭제되었거나 찾을 수 없는 댓글입니다.");
      }
    });
    const t = setTimeout(() => setHighlightId(null), 1600);
    return () => clearTimeout(t);
  }, [items, show]);

  // 실시간(SSE): 같은 글을 보는 다른 뷰어의 댓글·삭제를 트리에 병합(피드 연결 공유).
  // 본인 낙관적 삽입은 applyCreated의 id dedup으로 중복 흡수. 원격 이벤트는 스크롤 없음.
  // 재접속(resync) 시엔 현재 로드량만큼 다시 받아 끊긴 동안의 유실을 메운다(아래).
  useFeedEvent((ev) => {
    // 재접속: 끊긴 동안의 유실을 메우려 현재 로드량만큼 다시 받아 트리 교체(스크롤 없음).
    if (ev.kind === "resync") {
      // 로드량만큼(액션이 최소 한 페이지로 하한 보정) 다시 받아 트리 교체.
      // 리페치 await 중 도착한 라이브 이벤트가 직후 결과로 덮일 수 있으나(창이 짧음),
      // 다음 이벤트/재접속/더보기로 자가복구 — 기존 v1 한계와 동급으로 수용.
      void resyncCommentsAction(feedId, sort, items.length).then((page) =>
        setTree((t) =>
          unpinIfLoaded({
            // 다시 받은 앞 묶음에 "답글 더 보기"로 펼쳐 둔 뒤쪽 답글을 이어 붙인다(약 10분마다 재연결)
            items: keepLoadedReplies(page.items, t.items),
            total: page.total,
            pinned: t.pinned,
          }),
        ),
      );
      return;
    }
    // 글 좋아요·리액션은 각 버튼 몫이라 댓글 트리에선 무시.
    if (ev.kind === "feedLike" || ev.kind === "feedReaction") return;
    setTree((t) => {
      if (ev.kind === "created")
        // 새 상위 댓글은 목록에만, 답글은 부모가 있는 쪽(목록 또는 고정 스레드)에
        return applyBoth(
          t,
          (i, n) => applyCreated(i, n, ev.parentId, ev.node),
          { pinned: ev.parentId !== null },
        );
      if (ev.kind === "edited")
        return applyBoth(t, (i, n) => applyEdited(i, n, ev.id, ev.content));
      if (ev.kind === "likeCount")
        return applyBoth(t, (i, n) => applyLikeCount(i, n, ev.id, ev.count));
      if (ev.kind === "reaction")
        return applyBoth(t, (i, n) =>
          applyReaction(i, n, ev.id, ev.emoji, ev.count),
        );
      return applyBoth(t, (i, n) => applyDeleted(i, n, ev.id, ev.parentId));
    });
  });

  function focusAfterRender(id: string) {
    pendingScroll.current = id;
  }

  // 본인 작성분: 트리에 병합 + 해당 댓글로 스크롤.
  function onCreatedTop(comment: CommentNode) {
    setTree((t) =>
      applyBoth(t, (i, n) => applyCreated(i, n, null, comment), {
        pinned: false,
      }),
    );
    focusAfterRender(comment.id);
  }

  function onCreatedReply(parentId: string, reply: CommentNode) {
    setTree((t) => applyBoth(t, (i, n) => applyCreated(i, n, parentId, reply)));
    focusAfterRender(reply.id);
  }

  // 큰 스레드의 남은 답글 한 묶음(목록·고정 스레드 어느 쪽이든 그 부모에 끼움).
  async function onLoadMoreReplies(parentId: string, cursor: string) {
    const res = await loadMoreRepliesAction(feedId, parentId, cursor);
    setTree((t) =>
      applyBoth(t, (i, n) =>
        applyMoreReplies(i, n, parentId, res.nodes, res.cursor),
      ),
    );
    return res.nodes[0]?.id;
  }

  function onEdited(id: string, content: string) {
    setTree((t) => applyBoth(t, (i, n) => applyEdited(i, n, id, content)));
  }

  function requestDelete(id: string) {
    deleteIdRef.current = id;
    confirmRef.current?.showModal();
  }

  function confirmDelete() {
    const id = deleteIdRef.current;
    confirmRef.current?.close();
    if (!id) return;
    deleteIdRef.current = null;

    const before = tree;
    setTree((t) => applyBoth(t, (i, n) => applyDeleted(i, n, id)));
    startDelete(async () => {
      const res = await deleteCommentAction(id, feedId, slug);
      // 서버가 거절하면(요청 한도·권한 등) 되돌리고 이유를 알린다 — 예전엔 실패해도 "삭제되었습니다"였다.
      if (res && "error" in res) {
        setTree(before);
        show(res.error);
        return;
      }
      show("댓글이 삭제되었습니다.", "success");
    });
  }

  function loadMore() {
    startMore(async () => {
      const res = await loadMoreCommentsAction(feedId, sort, items.length);
      // 실시간으로 이미 들어온 댓글이 다음 페이지에 중복으로 올 수 있어 dedup.
      setTree((t) =>
        unpinIfLoaded({
          items: appendLoaded(t.items, res.items),
          total: res.total,
          pinned: t.pinned,
        }),
      );
    });
  }

  return (
    <MutedUsersProvider ids={mutedUserIds}>
      <ReplyBlockProvider all={postBlock !== null} ids={blockedUserIds}>
        <div className="mt-8 mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold tracking-tight">댓글 {total}</h2>
          <div
            role="group"
            aria-label="댓글 정렬"
            className="inline-flex rounded-full border border-black/15 p-0.5 text-sm dark:border-white/20"
          >
            <SortLink
              slug={slug}
              value="popular"
              current={sort}
              label="인기순"
            />
            <SortLink
              slug={slug}
              value="newest"
              current={sort}
              label="최신순"
            />
          </div>
        </div>

        <div className="mb-6">
          {canParticipate && postBlock ? (
            // 차단 관계: 다 쓰고 나서야 거절당하지 않게 입력창 대신 안내(서버도 막는다 — lib/comments)
            <p className="rounded-lg border border-black/[.08] px-4 py-3 text-sm text-zinc-600 dark:border-white/[.145] dark:text-zinc-300">
              {postBlock === "by-me" ? (
                <>
                  차단한 회원의 글에는 댓글을 달 수 없습니다.{" "}
                  {postAuthorId && (
                    <Link
                      href={`/u/${postAuthorId}`}
                      className="underline underline-offset-4"
                    >
                      프로필에서 차단 해제
                    </Link>
                  )}
                </>
              ) : (
                "이 글에는 댓글을 달 수 없습니다."
              )}
            </p>
          ) : (
            <CommentForm
              feedId={feedId}
              slug={slug}
              canParticipate={canParticipate}
              onCreated={onCreatedTop}
            />
          )}
        </div>

        {pinned.length > 0 && (
          // 링크(알림·프로필)로 연 댓글이 아직 불러온 목록 밖 — 그 스레드만 먼저 보여 준다.
          <section
            aria-labelledby="pinned-comment-title"
            className="mb-6 rounded-lg border border-amber-300/60 p-3 dark:border-amber-400/30"
          >
            <h3
              id="pinned-comment-title"
              className="mb-2 text-xs font-medium text-zinc-500"
            >
              링크로 연 댓글
            </h3>
            <ul className="flex flex-col gap-3">
              {pinned.map((c) => (
                <CommentItem
                  key={c.id}
                  node={c}
                  feedId={feedId}
                  slug={slug}
                  canParticipate={canParticipate}
                  actorUserId={actorUserId}
                  isAdmin={isAdmin}
                  linkAuthors={linkAuthors}
                  highlightId={highlightId}
                  initialHighlightId={initialHighlightId}
                  onRequestDelete={requestDelete}
                  onCreatedReply={onCreatedReply}
                  onEdited={onEdited}
                  onLoadMoreReplies={onLoadMoreReplies}
                />
              ))}
            </ul>
          </section>
        )}

        {items.length === 0 ? (
          <p className="text-sm text-zinc-500">첫 댓글을 남겨보세요.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {items.map((c) => (
              <CommentItem
                key={c.id}
                node={c}
                feedId={feedId}
                slug={slug}
                canParticipate={canParticipate}
                actorUserId={actorUserId}
                isAdmin={isAdmin}
                linkAuthors={linkAuthors}
                highlightId={highlightId}
                initialHighlightId={initialHighlightId}
                onRequestDelete={requestDelete}
                onCreatedReply={onCreatedReply}
                onEdited={onEdited}
                onLoadMoreReplies={onLoadMoreReplies}
              />
            ))}
          </ul>
        )}

        {hasMore && (
          <div className="mt-6 text-center">
            <button
              type="button"
              onClick={loadMore}
              disabled={loadingMore}
              className="rounded-full border border-black/15 px-5 py-2 text-sm hover:bg-black/[.03] disabled:opacity-50 dark:border-white/20 dark:hover:bg-white/[.05]"
            >
              {loadingMore ? "불러오는 중…" : "댓글 더보기"}
            </button>
          </div>
        )}

        <dialog
          ref={confirmRef}
          aria-labelledby="comment-delete-title"
          className="bg-background text-foreground m-auto w-[min(90vw,22rem)] rounded-lg border border-black/15 p-5 shadow-xl backdrop:bg-black/40 dark:border-white/20"
        >
          <h2 id="comment-delete-title" className="text-base font-semibold">
            댓글을 삭제할까요?
          </h2>
          <p className="mt-2 text-sm text-zinc-500">
            삭제한 댓글은 되돌릴 수 없습니다.
          </p>
          <div className="mt-5 flex justify-end gap-2 text-sm">
            <button
              type="button"
              onClick={() => confirmRef.current?.close()}
              className="rounded border border-black/15 px-3 py-1.5 dark:border-white/20"
            >
              취소
            </button>
            <button
              type="button"
              onClick={confirmDelete}
              className="rounded bg-red-600 px-3 py-1.5 font-medium text-white"
            >
              삭제
            </button>
          </div>
        </dialog>

        <ToastViewport toasts={toasts} />
      </ReplyBlockProvider>
    </MutedUsersProvider>
  );
}

function SortLink({
  slug,
  value,
  current,
  label,
}: {
  slug: string;
  value: CommentSort;
  current: CommentSort;
  label: string;
}) {
  const active = current === value;
  return (
    <Link
      href={`/feed/${slug}?sort=${value}`}
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={`rounded-full px-3 py-1 ${
        active
          ? "bg-zinc-900 font-medium text-white dark:bg-white dark:text-zinc-900"
          : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
      }`}
    >
      {label}
    </Link>
  );
}
