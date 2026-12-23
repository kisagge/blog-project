"use client";
import { useState, useTransition } from "react";
import { followAction, unfollowAction } from "./follow-actions";

// 팔로우 토글. 실패하면 되돌리고 이유를 알린다(role=alert) — 예전엔 말없이 되돌아가 왜 안 되는지 알 수 없었다
// (차단 사이·대상 상태 등).
export default function FollowButton({
  targetId,
  initialFollowing,
}: {
  targetId: string;
  initialFollowing: boolean;
}) {
  const [following, setFollowing] = useState(initialFollowing);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function toggle() {
    const next = !following;
    setFollowing(next); // 낙관적 토글
    setError("");
    startTransition(async () => {
      const res = next
        ? await followAction(targetId)
        : await unfollowAction(targetId);
      if ("error" in res) {
        setFollowing(!next); // 실패 롤백
        setError(res.error);
      } else setFollowing(res.following);
    });
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        onClick={toggle}
        disabled={pending}
        aria-pressed={following}
        className={
          following
            ? "w-fit rounded-full border border-black/15 px-4 py-1.5 text-sm font-medium disabled:opacity-50 dark:border-white/20"
            : "bg-foreground text-background w-fit rounded-full px-4 py-1.5 text-sm font-medium disabled:opacity-50"
        }
      >
        {following ? "팔로잉" : "팔로우"}
      </button>
      {error && (
        <span role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </span>
      )}
    </span>
  );
}
