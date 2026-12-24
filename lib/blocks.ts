import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import type { Result } from "@/lib/result";

// 회원 차단. 숨기기(lib/mutes — 내 화면에서 안 보임)는 상대가 여전히 내 글에 댓글·답글을 달고, 멘션하고,
// 팔로우할 수 있었다 → 차단은 거기에 더해 두 사람 사이의 주고받기를 막는다(어느 쪽이 차단했든):
// 상대 글에 댓글·상대 댓글에 답글(lib/comments), 팔로우(lib/follows), 답글·멘션·댓글 알림(lib/notifications).
// 차단하면 서로의 팔로우를 푼다. 내 화면에서 상대 콘텐츠를 빼는 건 getMutedIds가 차단도 함께 센다.
// 상대에게 알리지 않고, 막힌 쪽엔 일반 문구만 보인다.

export async function blockUser(
  blockerId: string,
  blockedId: string,
): Promise<Result> {
  if (blockerId === blockedId)
    return { ok: false, error: "자기 자신은 차단할 수 없습니다." };
  const target = await prisma.user.findUnique({
    where: { id: blockedId },
    select: { role: true, status: true },
  });
  if (!target || target.role !== "member" || target.status !== "approved")
    return { ok: false, error: "차단할 수 없는 회원입니다." };
  await prisma.$transaction([
    prisma.block.upsert({
      where: { blockerId_blockedId: { blockerId, blockedId } },
      create: { blockerId, blockedId },
      update: {},
    }),
    prisma.follow.deleteMany({
      where: {
        OR: [
          { followerId: blockerId, followingId: blockedId },
          { followerId: blockedId, followingId: blockerId },
        ],
      },
    }),
  ]);
  return { ok: true };
}

export async function unblockUser(blockerId: string, blockedId: string) {
  await prisma.block.deleteMany({ where: { blockerId, blockedId } });
}

export async function isBlocked(
  blockerId: string,
  blockedId: string,
): Promise<boolean> {
  const row = await prisma.block.findUnique({
    where: { blockerId_blockedId: { blockerId, blockedId } },
    select: { id: true },
  });
  return row !== null;
}

// 두 사람 사이의 차단 방향: "by-me"(a가 b를 차단) · "by-them"(b가 a를 차단) · null(없음). 양쪽 다면 by-me.
// db: 호출부 트랜잭션 안에서 확인과 쓰기를 함께 하려면 tx를 넘긴다(확인 뒤 쓰기 전에 차단이 끼어들지 않게).
export async function blockBetween(
  a: string,
  b: string,
  db: Pick<typeof prisma, "block"> = prisma,
): Promise<"by-me" | "by-them" | null> {
  if (a === b) return null;
  const rows = await db.block.findMany({
    where: {
      OR: [
        { blockerId: a, blockedId: b },
        { blockerId: b, blockedId: a },
      ],
    },
    select: { blockerId: true },
  });
  if (rows.some((r) => r.blockerId === a)) return "by-me";
  return rows.length > 0 ? "by-them" : null;
}

// 내가 차단한 회원 id들 — 내 화면에서 그 회원의 콘텐츠를 빼는 데(lib/mutes getMutedIds가 합친다).
export const getBlockedIds = cache(async (blockerId: string) => {
  const rows = await prisma.block.findMany({
    where: { blockerId },
    select: { blockedId: true },
  });
  return rows.map((r) => r.blockedId);
});

// 알림 받을 사람 중 보낸 사람과 차단 관계(어느 방향이든)인 사람 — 일괄 알림(멘션·새 글)에서 걸러낸다.
export async function blockedAmong(
  recipientIds: string[],
  fromUserId: string,
): Promise<Set<string>> {
  if (recipientIds.length === 0) return new Set();
  const rows = await prisma.block.findMany({
    where: {
      OR: [
        { blockedId: fromUserId, blockerId: { in: recipientIds } },
        { blockerId: fromUserId, blockedId: { in: recipientIds } },
      ],
    },
    select: { blockerId: true, blockedId: true },
  });
  return new Set(
    rows.map((r) => (r.blockerId === fromUserId ? r.blockedId : r.blockerId)),
  );
}

// 차단한 회원 목록(내 계정 화면) — 최근 차단 순.
export async function listBlockedUsers(blockerId: string) {
  const rows = await prisma.block.findMany({
    where: { blockerId },
    orderBy: { createdAt: "desc" },
    select: {
      createdAt: true,
      blocked: { select: { id: true, nickname: true, avatarUrl: true } },
    },
  });
  return rows.map((r) => ({ ...r.blocked, blockedAt: r.createdAt }));
}

// 나와 차단 관계(어느 방향이든)인 회원 id들 — 댓글 화면에서 답글 버튼을 미리 숨기는 데(서버는 addComment가 막는다).
export const getBlockRelatedIds = cache(async (userId: string) => {
  const rows = await prisma.block.findMany({
    where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
    select: { blockerId: true, blockedId: true },
  });
  return [
    ...new Set(
      rows.map((r) => (r.blockerId === userId ? r.blockedId : r.blockerId)),
    ),
  ];
});
