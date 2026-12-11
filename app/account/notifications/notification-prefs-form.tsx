"use client";
import { useActionState, useState } from "react";
import { PRIMARY_BTN } from "@/lib/ui";
import { updateNotificationPrefsAction, type NotifPrefsState } from "./actions";

export default function NotificationPrefsForm({
  prefs,
}: {
  prefs: {
    onReply: boolean;
    onComment: boolean;
    onMention: boolean;
    onFollow: boolean;
    onFollowedPost: boolean;
    onSitePost: boolean;
  };
}) {
  const [state, action, pending] = useActionState<NotifPrefsState, FormData>(
    updateNotificationPrefsAction,
    undefined,
  );
  // controlled 체크박스 + 초기 prefs와 비교해 변경 없으면 저장 비활성화.
  const [onReply, setOnReply] = useState(prefs.onReply);
  const [onComment, setOnComment] = useState(prefs.onComment);
  const [onMention, setOnMention] = useState(prefs.onMention);
  const [onFollow, setOnFollow] = useState(prefs.onFollow);
  const [onFollowedPost, setOnFollowedPost] = useState(prefs.onFollowedPost);
  const [onSitePost, setOnSitePost] = useState(prefs.onSitePost);
  const dirty =
    onReply !== prefs.onReply ||
    onComment !== prefs.onComment ||
    onMention !== prefs.onMention ||
    onFollow !== prefs.onFollow ||
    onFollowedPost !== prefs.onFollowedPost ||
    onSitePost !== prefs.onSitePost;

  return (
    <form action={action} className="flex w-full max-w-md flex-col gap-5">
      <fieldset className="flex flex-col gap-3">
        <legend className="sr-only">알림 종류</legend>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name="onSitePost"
            checked={onSitePost}
            onChange={(e) => setOnSitePost(e.target.checked)}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            <span className="font-medium">블로그 새 글</span>
            <span className="block text-zinc-500">
              블로그에 새 글이 올라오면 알림을 받습니다.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name="onReply"
            checked={onReply}
            onChange={(e) => setOnReply(e.target.checked)}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            <span className="font-medium">답글 알림</span>
            <span className="block text-zinc-500">
              내 댓글에 답글이 달리면 알림을 받습니다.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name="onComment"
            checked={onComment}
            onChange={(e) => setOnComment(e.target.checked)}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            <span className="font-medium">내 글 댓글 알림</span>
            <span className="block text-zinc-500">
              내가 쓴 글에 댓글이 달리면 알림을 받습니다.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name="onMention"
            checked={onMention}
            onChange={(e) => setOnMention(e.target.checked)}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            <span className="font-medium">멘션 알림</span>
            <span className="block text-zinc-500">
              누군가 댓글에서 나를 @멘션하면 알림을 받습니다.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name="onFollow"
            checked={onFollow}
            onChange={(e) => setOnFollow(e.target.checked)}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            <span className="font-medium">팔로우 알림</span>
            <span className="block text-zinc-500">
              누군가 나를 팔로우하면 알림을 받습니다.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name="onFollowedPost"
            checked={onFollowedPost}
            onChange={(e) => setOnFollowedPost(e.target.checked)}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            <span className="font-medium">팔로우한 회원의 새 글</span>
            <span className="block text-zinc-500">
              내가 팔로우한 회원이 새 글을 게시하면 알림을 받습니다.
            </span>
          </span>
        </label>
      </fieldset>

      {state?.done && (
        <p role="status" className="text-sm text-green-700 dark:text-green-400">
          알림 설정을 저장했습니다.
        </p>
      )}
      {state?.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending || !dirty}
        className={PRIMARY_BTN}
      >
        {pending ? "저장 중…" : "저장"}
      </button>
    </form>
  );
}
