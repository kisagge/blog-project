"use client";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import ConfirmDialog from "@/app/confirm-dialog";
import { blockAction, unblockAction } from "./block-actions";

const BTN =
  "w-fit rounded-full border border-black/15 px-4 py-1.5 text-sm font-medium disabled:opacity-50 dark:border-white/20";

// 회원 차단 토글(프로필·내 계정 차단 목록 공용). 차단은 서로의 팔로우가 풀려 되돌리기 어려우니 확인 창을 거치고,
// 해제는 바로. 결과는 role=status, 실패는 role=alert.
export default function BlockButton({
  targetId,
  nickname,
  initialBlocked,
}: {
  targetId: string;
  nickname: string;
  initialBlocked: boolean;
}) {
  const [blocked, setBlocked] = useState(initialBlocked);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const descId = useId();
  // 차단·해제하면 버튼이 다른 요소로 바뀌어(확인 창 트리거 ↔ 해제 버튼) 포커스가 사라졌다 → 바뀐 버튼으로 옮긴다.
  const wrap = useRef<HTMLSpanElement>(null);
  const toggled = useRef(false);
  useEffect(() => {
    if (!toggled.current) return;
    toggled.current = false;
    wrap.current?.querySelector("button")?.focus();
  }, [blocked]);

  async function run(next: boolean) {
    setError("");
    const res = next
      ? await blockAction(targetId)
      : await unblockAction(targetId);
    if ("error" in res) {
      setError(res.error);
      return;
    }
    toggled.current = true;
    setBlocked(res.blocked);
    setMessage(
      res.blocked
        ? `${nickname}님을 차단했습니다.`
        : `${nickname}님 차단을 해제했습니다.`,
    );
  }

  return (
    <span ref={wrap} className="inline-flex flex-col gap-1">
      {blocked ? (
        <button
          type="button"
          onClick={() => startTransition(() => run(false))}
          disabled={pending}
          aria-describedby={descId}
          className={BTN}
        >
          차단 해제
        </button>
      ) : (
        <ConfirmDialog
          triggerLabel="차단"
          triggerClassName={BTN}
          title={`${nickname}님을 차단할까요?`}
          desc="서로 상대 글에 댓글·상대 댓글에 답글을 달 수 없고, 팔로우·멘션 알림도 주고받지 않습니다. 서로의 팔로우는 지금 풀립니다. 이 회원의 글·댓글은 내 화면에서 숨겨지고, 상대에게는 알리지 않습니다."
          confirmLabel="차단하기"
          confirmClassName="bg-red-600"
          onConfirm={() => run(true)}
        />
      )}
      <span id={descId} className="sr-only">
        차단하면 서로 댓글·팔로우를 주고받지 않습니다. 상대는 알 수 없습니다.
      </span>
      <span role="status" className="text-xs text-zinc-500">
        {message}
      </span>
      {error && (
        <span role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </span>
      )}
    </span>
  );
}
