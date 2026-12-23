import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import type { Result } from "@/lib/result";
import { getBlockedIds } from "@/lib/blocks";

// 회원 숨기기(뮤트) — 일방향·비공개. 숨긴 회원의 댓글은 접히고(앱 화면), 회원 글 목록에서 빠지고,
// 그 회원이 일으킨 알림이 오지 않는다. 직접 프로필을 열면 그대로 보인다.

export async function muteUser(
  muterId: string,
  mutedId: string,
): Promise<Result> {
  if (muterId === mutedId)
    return { ok: false, error: "자기 자신은 숨길 수 없습니다." };
  const target = await prisma.user.findUnique({
    where: { id: mutedId },
    select: { role: true, status: true },
  });
  if (!target || target.role !== "member" || target.status !== "approved")
    return { ok: false, error: "숨길 수 없는 회원입니다." };
  try {
    await prisma.mute.create({ data: { muterId, mutedId } });
  } catch {
    // 이미 숨김(unique 충돌, 동시 요청 포함) → 성공으로 간주
  }
  return { ok: true };
}

export async function unmuteUser(muterId: string, mutedId: string) {
  await prisma.mute.deleteMany({ where: { muterId, mutedId } });
}

export async function isMuted(
  muterId: string,
  mutedId: string,
): Promise<boolean> {
  const m = await prisma.mute.findUnique({
    where: { muterId_mutedId: { muterId, mutedId } },
    select: { id: true },
  });
  return m !== null;
}

// 내 화면에서 뺄 회원 id들 — 숨긴 회원 + 차단한 회원(lib/blocks). 같은 요청 안(목록·댓글) 중복 조회를 1회로.
// 숨기기 버튼 상태(isMuted)·숨긴 회원 목록은 숨기기만 본다.
export const getMutedIds = cache(async (muterId: string): Promise<string[]> => {
  const [rows, blocked] = await Promise.all([
    prisma.mute.findMany({
      where: { muterId },
      select: { mutedId: true },
    }),
    getBlockedIds(muterId),
  ]);
  return [...new Set([...rows.map((r) => r.mutedId), ...blocked])];
});

// 숨긴 회원 목록(내 계정 화면) — 최근 숨긴 순.
export async function listMutedUsers(muterId: string) {
  const rows = await prisma.mute.findMany({
    where: { muterId },
    orderBy: { createdAt: "desc" },
    select: {
      createdAt: true,
      muted: { select: { id: true, nickname: true, avatarUrl: true } },
    },
  });
  return rows.map((r) => ({ ...r.muted, mutedAt: r.createdAt }));
}

// 알림 수신자 중 보낸 사람(fromUserId)을 숨긴 회원 — 일괄 알림(멘션·새 글)에서 걸러낸다.
export async function mutedAmong(
  recipientIds: string[],
  fromUserId: string,
): Promise<Set<string>> {
  if (recipientIds.length === 0) return new Set();
  const rows = await prisma.mute.findMany({
    where: { mutedId: fromUserId, muterId: { in: recipientIds } },
    select: { muterId: true },
  });
  return new Set(rows.map((r) => r.muterId));
}
