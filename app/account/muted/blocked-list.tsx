"use client";
import Link from "next/link";
import { useState } from "react";
import BlockButton from "@/app/u/block-button";
import Avatar from "@/app/avatar";
import KstTime from "@/app/ui/kst-time";

type BlockedUser = {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  blockedAt: string;
};

// 차단한 회원 목록. 숨긴 회원 목록과 같이 처음 받은 목록을 붙잡아 둔다 — 해제한 항목이 바로 사라지지 않게
// (결과 안내 유지, 실수로 해제했으면 그 자리에서 다시 차단).
export default function BlockedList({
  initialUsers,
}: {
  initialUsers: BlockedUser[];
}) {
  const [users] = useState(initialUsers);
  if (users.length === 0)
    return <p className="text-sm text-zinc-500">차단한 회원이 없습니다.</p>;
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
                <KstTime value={u.blockedAt} />에 차단
              </p>
            </div>
          </div>
          <BlockButton targetId={u.id} nickname={u.nickname} initialBlocked />
        </li>
      ))}
    </ul>
  );
}
