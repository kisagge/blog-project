"use client";
import { useFormStatus } from "react-dom";

// 인증 코드 재전송 버튼 — 보내는 동안 눌렀는지 알 수 있게(겹쳐 누르면 발급 한도에 걸린다).
export default function ResendButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full text-sm text-zinc-500 underline disabled:opacity-50"
    >
      {pending ? "보내는 중…" : "코드 재전송"}
    </button>
  );
}
