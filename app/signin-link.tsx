"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { signinHref } from "@/lib/next-path";

// 로그인 링크 — 지금 보던 화면을 돌아갈 경로로 붙인다(로그인 뒤 그 화면으로). 헤더·드로어·로그인 안내창·회원 게이트 공용.
export default function SigninLink({
  className,
  onClick,
  children,
}: {
  className?: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <Link
      href={signinHref(usePathname())}
      className={className}
      onClick={onClick}
    >
      {children}
    </Link>
  );
}
