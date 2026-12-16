import { redirect } from "next/navigation";
import { getMemberSession } from "@/lib/dal";
import { listMutedUsers } from "@/lib/mutes";
import AccountTabs from "../account-tabs";
import MutedList from "./muted-list";
import { signinHref } from "@/lib/next-path";

export const metadata = { title: "숨긴 회원", robots: { index: false } };

export default async function MutedPage() {
  const session = await getMemberSession();
  if (!session) redirect(signinHref("/account/muted"));
  const users = await listMutedUsers(session.userId);

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">내 계정</h1>
      <AccountTabs active="muted" />
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight">숨긴 회원</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-300">
          숨긴 회원의 댓글은 접혀서 보이고, 커뮤니티 글 목록에서 빠지며, 그 회원
          때문에 생기는 알림이 오지 않습니다. 상대는 알 수 없습니다. 회원
          프로필에서도 숨기거나 해제할 수 있습니다.
        </p>
        <MutedList
          initialUsers={users.map((u) => ({
            ...u,
            mutedAt: u.mutedAt.toISOString(),
          }))}
        />
      </section>
    </main>
  );
}
