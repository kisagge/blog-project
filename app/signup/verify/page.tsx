import Link from "next/link";
import { redirect } from "next/navigation";
import { getSignupCookie } from "@/lib/signup-token";
import SignupVerifyForm from "./verify-form";
import ResendNotice from "@/app/ui/resend-notice";

export const metadata = { title: "가입 이메일 인증", robots: { index: false } };

export default async function SignupVerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ resent?: string }>;
}) {
  const { resent } = await searchParams;
  const cookie = await getSignupCookie();
  if (!cookie) redirect("/signup");
  if (cookie.verified)
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center gap-6 px-6 py-24 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">
          이메일 인증 완료
        </h1>
        <p role="status" className="text-sm">
          가입 신청이 관리자에게 전달되었습니다. 관리자가 승인하면 로그인할 수
          있고, 결과는 메일로 알려 드립니다.
        </p>
        <Link href="/" className="text-sm text-zinc-500 underline">
          홈으로
        </Link>
      </main>
    );
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center gap-8 px-6 py-24">
      <h1 className="text-2xl font-semibold tracking-tight">이메일 인증</h1>
      <p className="-mt-4 text-center text-sm text-zinc-500">
        <span className="font-medium">{cookie.email}</span> 로 보낸 6자리 코드를
        입력하면 가입 신청이 관리자에게 전달됩니다.
      </p>
      <ResendNotice resent={resent} />
      <SignupVerifyForm expiresAt={cookie.expiresAt} />
      <p className="text-sm text-zinc-500">
        이메일을 잘못 입력했나요?{" "}
        <Link href="/signup" className="underline">
          다시 신청하기
        </Link>
      </p>
    </main>
  );
}
