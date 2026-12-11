import { notFound } from "next/navigation";
import Link from "next/link";
import { getViewerRole } from "@/lib/dal";
import { getMemberProfile } from "@/lib/users";
import { listFollowers, listFollowing } from "@/lib/follows";
import { guardPublicAccess } from "@/lib/site-config";
import MemberGate from "@/app/member-gate";
import Avatar from "@/app/avatar";
import Pager from "@/app/ui/pager";

// 프로필의 팔로워·팔로잉 목록(예전엔 수만 보이고 누가 팔로우하는지 볼 수 없었다). 프로필과 같이 회원 전용,
// 없는 회원은 404. 최근 팔로우 순, 페이지 나눔.
export default async function FollowListPage({
  id,
  kind,
  page,
}: {
  id: string;
  kind: "followers" | "following";
  page: number;
}) {
  // 레이아웃 가드는 페이지 렌더를 막지 못한다(병렬 렌더) → 페이지에서도 가드.
  await guardPublicAccess();
  if ((await getViewerRole()) === "anon")
    return (
      <MemberGate
        title="회원만 볼 수 있는 목록입니다"
        backHref="/community"
        backLabel="커뮤니티"
      />
    );
  const profile = await getMemberProfile(id);
  if (!profile) notFound();
  const { items, total, pageSize } =
    kind === "followers"
      ? await listFollowers(id, page)
      : await listFollowing(id, page);
  const label = kind === "followers" ? "팔로워" : "팔로잉";

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-6 py-16">
      <div>
        <Link
          href={`/u/${id}`}
          className="text-sm text-zinc-500 hover:underline"
        >
          ← {profile.nickname} 님의 프로필
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">
          {profile.nickname} 님의 {label} {total.toLocaleString()}
        </h1>
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-zinc-500">
          {kind === "followers"
            ? "아직 팔로워가 없습니다."
            : "아직 팔로우한 회원이 없습니다."}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-black/[.06] dark:divide-white/[.1]">
          {items.map((u) => (
            <li key={u.id} className="flex items-center gap-3 py-3">
              <Avatar src={u.avatarUrl} nickname={u.nickname} size={40} />
              <div className="min-w-0">
                <Link
                  href={`/u/${u.id}`}
                  className="font-medium hover:underline"
                >
                  {u.nickname}
                </Link>
                {u.bio && (
                  <p className="truncate text-sm text-zinc-500">{u.bio}</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pager
        page={page}
        total={total}
        pageSize={pageSize}
        basePath={`/u/${id}/${kind}`}
      />
    </main>
  );
}

// ?page= 값 → 1 이상 정수(그 외는 1).
export function pageParam(raw?: string): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}
