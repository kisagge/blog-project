import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/dal";
import { prisma } from "@/lib/prisma";
import AccountForm from "./account-form";
import AccountTabs from "./account-tabs";
import MemberSessionsForm from "./member-sessions-form";
import { signinHref } from "@/lib/next-path";

export const metadata = { title: "내 정보" };

export default async function AccountPage() {
  const session = await getSession();
  if (session?.role !== "member") redirect(signinHref("/account"));
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { email: true, nickname: true, bio: true, avatarUrl: true },
  });
  if (!user) redirect(signinHref("/account"));

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">내 계정</h1>
      <AccountTabs active="info" />
      <AccountForm
        email={user.email}
        nickname={user.nickname}
        bio={user.bio ?? ""}
        avatarUrl={user.avatarUrl ?? ""}
      />
      <MemberSessionsForm />
      <section
        aria-labelledby="my-data-title"
        className="rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]"
      >
        <h2 id="my-data-title" className="font-medium">
          내 데이터 받기
        </h2>
        <p className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-300">
          내가 쓴 글(마크다운 원문)·댓글·저장한 글을 파일(JSON) 하나로 받습니다.
        </p>
        {/* 파일 내려받기라 화면 이동(Link)이 아니라 보통 링크 */}
        <a
          href="/account/export"
          download
          className="mt-3 inline-block rounded-full border border-black/15 px-4 py-2 text-sm hover:bg-black/[.04] dark:border-white/20 dark:hover:bg-white/[.06]"
        >
          파일 받기
        </a>
      </section>
      <p className="flex justify-end gap-4 border-t border-black/[.08] pt-6 text-sm dark:border-white/[.145]">
        <Link
          href="/account/password"
          className="text-zinc-500 hover:text-zinc-900 hover:underline dark:hover:text-zinc-100"
        >
          비밀번호 변경
        </Link>
        <Link
          href="/account/withdraw"
          className="text-zinc-500 hover:text-red-600 hover:underline dark:hover:text-red-400"
        >
          회원 탈퇴
        </Link>
      </p>
    </main>
  );
}
