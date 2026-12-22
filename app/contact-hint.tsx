import Link from "next/link";
import { getContactEmail } from "@/lib/site-config";

// 로그인·가입·점검 화면 아래 문의 안내 — 문의 이메일이 설정됐을 때만(차단·거절·가입 불가 안내를 받은 사람이 갈 곳).
export default async function ContactHint() {
  if (!(await getContactEmail())) return null;
  return (
    <p className="text-sm text-zinc-600 dark:text-zinc-400">
      문제가 있나요?{" "}
      <Link href="/contact" className="underline underline-offset-4">
        문의하기
      </Link>
    </p>
  );
}
