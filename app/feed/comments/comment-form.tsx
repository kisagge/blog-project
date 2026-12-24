"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import type { CommentNode } from "@/lib/comments";
import { useLoginPrompt } from "../login-prompt";
import { addCommentAction, type AddCommentResult } from "./comment-actions";
import {
  draftKey,
  loadDraft,
  saveDraft,
  clearDraft,
  pruneDrafts,
} from "@/lib/draft-store";
import { COMMENT_MAX_LENGTH } from "@/lib/limits";

const MAX = COMMENT_MAX_LENGTH;

export default function CommentForm({
  feedId,
  slug,
  parentId,
  canParticipate,
  placeholder = "댓글을 입력하세요",
  onCreated,
}: {
  feedId: string;
  slug: string;
  parentId?: string;
  canParticipate: boolean;
  placeholder?: string;
  onCreated?: (comment: CommentNode) => void;
}) {
  const action = addCommentAction.bind(null, { feedId, slug, parentId });
  // 최상위 댓글 박스만 자동저장(답글은 일시적이라 제외). 글당 키 1개.
  const draftK = parentId ? null : draftKey("member", `comment:${feedId}`);
  const [content, setContent] = useState("");
  const [state, formAction, pending] = useActionState<
    AddCommentResult | undefined,
    FormData
  >(async (s, fd) => {
    const r = await action(s, fd);
    if (r && "comment" in r) {
      setContent("");
      if (draftK) clearDraft(draftK);
      onCreated?.(r.comment);
    }
    return r;
  }, undefined);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const promptLogin = useLoginPrompt();
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 마운트: 저장된 초안 조용히 복원(댓글은 짧아 배너 없이 프리필).
  useEffect(() => {
    if (!draftK) return;
    pruneDrafts();
    const saved = loadDraft<string>(draftK);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved) setContent(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 내용 변경 디바운스 저장(비면 삭제). best-effort.
  useEffect(() => {
    if (!draftK) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      if (content.trim()) saveDraft(draftK, content);
      else clearDraft(draftK);
    }, 600);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [content, draftK]);

  // 입력에 맞춰 높이 자동 확장. 최대 5줄(max-height)까지 늘고 그 이상은 스크롤.
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${ta.scrollHeight}px`;
  }, [content]);

  if (!canParticipate) {
    return (
      <button
        type="button"
        onClick={promptLogin}
        className="w-full rounded-lg border border-black/15 p-3 text-left text-sm text-zinc-500 dark:border-white/20"
      >
        {placeholder}
      </button>
    );
  }

  const tooLong = content.length > MAX;
  const empty = content.trim().length === 0;
  const disabled = pending || empty || tooLong;
  const error = state && "error" in state ? state.error : undefined;
  const errorId = `comment-error-${parentId ?? feedId}`;

  return (
    <form action={formAction} className="flex flex-col gap-2">
      <textarea
        ref={taRef}
        name="content"
        value={content}
        onChange={(e) => setContent(e.target.value)}
        maxLength={MAX}
        rows={1}
        placeholder={placeholder}
        // 이름(placeholder만으론 화면 읽기 프로그램에 이름 없는 편집 영역)·오류 연결. 답글 창은 열리면 바로 입력하게.
        aria-label={parentId ? "답글 입력" : "댓글 입력"}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        autoFocus={!!parentId}
        className="max-h-[7.75rem] min-h-[2.75rem] w-full resize-none overflow-y-auto rounded-lg border border-black/15 bg-transparent p-3 text-sm outline-none focus:border-black/40 dark:border-white/20 dark:focus:border-white/50"
      />
      <div className="flex items-center justify-between gap-3">
        {error ? (
          <p
            id={errorId}
            role="alert"
            className="text-sm text-red-600 dark:text-red-400"
          >
            {error}
          </p>
        ) : (
          <span
            className={`text-xs ${tooLong ? "text-red-600 dark:text-red-400" : "text-zinc-500"}`}
          >
            {content.length}/{MAX}
          </span>
        )}
        <button
          type="submit"
          disabled={disabled}
          className="bg-foreground text-background shrink-0 rounded-full px-4 py-1.5 text-sm font-medium disabled:opacity-40"
        >
          {pending ? "등록 중…" : parentId ? "답글" : "댓글 등록"}
        </button>
      </div>
    </form>
  );
}
