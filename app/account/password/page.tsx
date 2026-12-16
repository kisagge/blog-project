import Link from "next/link";
import { redirect } from "next/navigation";
import { getMemberSession } from "@/lib/dal";
import { prisma } from "@/lib/prisma";
import PasswordForm from "./password-form";
import { signinHref } from "@/lib/next-path";

export const metadata = { title: "비밀번호 변경", robots: { index: false } };

export default async function PasswordPage() {
  const session = await getMemberSession();
  if (!session) redirect(signinHref("/account/password"));
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { email: true },
  });
  if (!user) redirect(signinHref("/account/password"));
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-6 py-16">
      <Link
        href="/account"
        className="text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
      >
        ← 내 계정
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">비밀번호 변경</h1>
      <p className="text-sm text-zinc-600 dark:text-zinc-300">
        변경하면 이 기기를 제외한 모든 기기에서 로그아웃되고, 가입한 이메일로
        변경 안내가 발송됩니다.
      </p>
      <PasswordForm email={user.email} />
    </main>
  );
}
