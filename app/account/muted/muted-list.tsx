"use client";
import Link from "next/link";
import { useState } from "react";
import MuteButton from "@/app/u/mute-button";
import Avatar from "@/app/avatar";
import KstTime from "@/app/ui/kst-time";

type MutedUser = {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  mutedAt: string;
};

// 숨긴 회원 목록. 처음 받은 목록을 상태로 붙잡아 둔다 — 서버 액션 뒤 페이지가 다시 그려져도
// 방금 해제한 항목이 바로 사라지지 않게(결과 안내 유지, 실수로 해제했으면 그 자리에서 다시 숨기기).
// 다음 방문 때 새 목록으로 그려진다.
export default function MutedList({
  initialUsers,
}: {
  initialUsers: MutedUser[];
}) {
  const [users] = useState(initialUsers);
  if (users.length === 0)
    return <p className="text-sm text-zinc-500">숨긴 회원이 없습니다.</p>;
  return (
    <ul className="flex flex-col divide-y divide-black/[.06] dark:divide-white/[.1]">
      {users.map((u) => (
        <li key={u.id} className="flex items-center justify-between gap-3 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar src={u.avatarUrl} nickname={u.nickname} size={32} />
            <div className="min-w-0">
              <Link
                href={`/u/${u.id}`}
                className="block truncate font-medium hover:underline"
              >
                {u.nickname}
              </Link>
              <p className="text-xs text-zinc-500">
                <KstTime value={u.mutedAt} />에 숨김
              </p>
            </div>
          </div>
          <MuteButton targetId={u.id} nickname={u.nickname} initialMuted />
        </li>
      ))}
    </ul>
  );
}
