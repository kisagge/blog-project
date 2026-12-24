"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import ConfirmDialog from "@/app/confirm-dialog";
import { unpublishPostAction } from "./actions";

// 게시 취소 + 확인 모달. 내리면 다른 회원에게 보이지 않고 임시저장으로 돌아간다(댓글·반응은 남음).
// 내릴 수 없으면(임시저장 가득·가려진 글) 이유를 알린다 — 확인 모달은 바로 닫히므로 버튼 옆에.
export default function UnpublishPostButton({
  id,
  title,
}: {
  id: string;
  title: string;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  return (
    <>
      <ConfirmDialog
        triggerLabel="게시 취소"
        triggerAriaLabel={`‘${title}’ 게시 취소`}
        triggerClassName="text-zinc-600 hover:underline disabled:opacity-50 dark:text-zinc-300"
        pendingLabel="내리는 중…"
        title="게시를 취소할까요?"
        desc={`‘${title}’이(가) 다른 회원에게 보이지 않고 임시저장으로 돌아갑니다. 댓글·반응은 남고, 다시 게시하면 오늘 게시 한도를 하나 씁니다.`}
        confirmLabel="게시 취소"
        onConfirm={async () => {
          setError("");
          const r = await unpublishPostAction(id);
          if (r.ok) {
            router.push("/account/posts");
            router.refresh(); // 목록에서 눌렀으면 같은 주소라 다시 불러와야 반영된다
          } else setError(r.error ?? "게시를 취소하지 못했습니다.");
        }}
      />
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </>
  );
}
