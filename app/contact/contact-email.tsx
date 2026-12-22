"use client";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";

// 문의 이메일 — 버튼을 누르면 주소(뒤집어 base64로 받은 것)를 풀어 mailto 링크로 바꾸고 포커스를 옮긴다.
export default function ContactEmail({ encoded }: { encoded: string }) {
  const [email, setEmail] = useState<string | null>(null);
  const link = useRef<HTMLAnchorElement>(null);
  if (email)
    return (
      <p>
        <a
          ref={link}
          href={`mailto:${email}`}
          className="font-medium underline underline-offset-4"
        >
          {email}
        </a>
      </p>
    );
  return (
    <p>
      <button
        type="button"
        onClick={() => {
          flushSync(() => setEmail([...atob(encoded)].reverse().join("")));
          link.current?.focus();
        }}
        className="rounded border border-black/15 px-3 py-1.5 text-sm dark:border-white/20"
      >
        이메일 주소 보기
      </button>
    </p>
  );
}
