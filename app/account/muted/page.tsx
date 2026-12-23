import { redirect } from "next/navigation";
import { getMemberSession } from "@/lib/dal";
import { listMutedUsers } from "@/lib/mutes";
import AccountTabs from "../account-tabs";
import MutedList from "./muted-list";
import { signinHref } from "@/lib/next-path";
import { listBlockedUsers } from "@/lib/blocks";
import BlockedList from "./blocked-list";

export const metadata = { title: "숨김·차단", robots: { index: false } };

export default async function MutedPage() {
  const session = await getMemberSession();
  if (!session) redirect(signinHref("/account/muted"));
  const [users, blocked] = await Promise.all([
    listMutedUsers(session.userId),
    listBlockedUsers(session.userId),
  ]);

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
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight">차단한 회원</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-300">
          차단한 회원과는 서로 상대 글에 댓글·답글을 달 수 없고, 팔로우·멘션
          알림도 주고받지 않습니다. 그 회원의 글·댓글은 내 화면에서 숨겨지며,
          상대는 알 수 없습니다.
        </p>
        <BlockedList
          initialUsers={blocked.map((u) => ({
            ...u,
            blockedAt: u.blockedAt.toISOString(),
          }))}
        />
      </section>
    </main>
  );
}
