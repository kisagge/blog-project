import "server-only";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/app/generated/prisma/client";
import type { ReportReason, ReportTargetType } from "@/lib/report-reasons";
import { hideFeedImages, restoreFeedImages } from "@/lib/hidden-uploads";
import { swallow } from "@/lib/log";
import { nicknameKey } from "@/lib/nickname";
import { randomUUID } from "crypto";

type CreateInput = {
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  detail?: string | null;
};
type CreateResult =
  | { ok: true; created: boolean; firstForTarget: boolean }
  | { ok: false; error: string };

// 신고 당시 내용(관리자 큐 비교용). 글은 제목 + 본문 앞부분.
const SNAPSHOT_MAX = 2000;
export function reportSnapshot(
  t: { content: string } | { title: string; content: string },
): string {
  const text = "title" in t ? `${t.title}\n\n${t.content}` : t.content;
  return text.slice(0, SNAPSHOT_MAX);
}

// 프로필 신고 당시 모습(닉네임·소개·사진 주소) — 신고 뒤 바꿔도 관리자가 원래 프로필을 본다.
export function profileSnapshot(u: {
  nickname: string;
  bio: string | null;
  avatarUrl: string | null;
}): string {
  return [
    `닉네임: ${u.nickname}`,
    u.bio ? `소개: ${u.bio}` : null,
    u.avatarUrl ? `사진: ${u.avatarUrl}` : null,
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, SNAPSHOT_MAX);
}

// 신고 적재. 대상 존재·본인 아님·미숨김·회원 콘텐츠 확인 후 적재(신고 당시 내용 함께).
// created=false면 같은 회원의 중복 신고, firstForTarget면 이 대상의 첫 신고(알림 판단용).
// 같은 회원이 이미 신고했어도 그 신고가 처리(기각·숨김 후 해제)된 뒤 내용이 바뀌었으면 다시 대기로 연다 —
// 신고되면 무난하게 고쳐 기각을 받고 원래대로 되돌리는 수법을 막는다(예전엔 재신고가 조용히 무시됐다).
export async function createReport(input: CreateInput): Promise<CreateResult> {
  const { reporterId, targetType, targetId, reason, detail } = input;

  // 대상별 작성자·숨김 여부 확인(회원 콘텐츠만 신고 가능 — 관리자 콘텐츠 제외).
  let ownerId: string | null;
  let hidden: boolean;
  let snapshot: string;
  if (targetType === "comment") {
    const c = await prisma.comment.findUnique({
      where: { id: targetId },
      select: {
        userId: true,
        content: true,
        hiddenAt: true,
        deletedAt: true,
        user: { select: { role: true } },
      },
    });
    if (!c || c.deletedAt)
      return { ok: false, error: "대상을 찾을 수 없습니다." };
    if (c.user.role === "admin")
      return { ok: false, error: "신고할 수 없는 콘텐츠입니다." };
    ownerId = c.userId;
    hidden = c.hiddenAt !== null;
    snapshot = reportSnapshot(c);
  } else if (targetType === "feed") {
    const f = await prisma.feed.findUnique({
      where: { id: targetId },
      select: { authorId: true, hiddenAt: true, title: true, content: true },
    });
    // 회원 글(authorId 존재)만 신고 대상. 관리자 글은 제외.
    if (!f || !f.authorId)
      return { ok: false, error: "대상을 찾을 수 없습니다." };
    ownerId = f.authorId;
    hidden = f.hiddenAt !== null;
    snapshot = reportSnapshot(f);
  } else {
    // 프로필: 승인 회원만(관리자 시스템 계정·탈퇴·대기 회원은 대상 아님).
    const u = await prisma.user.findFirst({
      where: { id: targetId, role: "member", status: "approved" },
      select: { id: true, nickname: true, bio: true, avatarUrl: true },
    });
    if (!u) return { ok: false, error: "대상을 찾을 수 없습니다." };
    if (u.id === reporterId)
      return { ok: false, error: "본인 프로필은 신고할 수 없습니다." };
    ownerId = u.id;
    hidden = false;
    snapshot = profileSnapshot(u);
  }

  if (ownerId === reporterId)
    return { ok: false, error: "본인 콘텐츠는 신고할 수 없습니다." };
  if (hidden) return { ok: false, error: "이미 가려진 콘텐츠입니다." };

  const data = { reason, detail: detail?.trim() || null, snapshot };
  // 이 대상의 첫 pending 신고면 관리자 알림 1회만(브리게이딩 스팸 완화).
  const opened = async () => ({
    ok: true as const,
    created: true,
    firstForTarget:
      (await prisma.report.count({
        where: { targetType, targetId, status: "pending" },
      })) === 1,
  });
  try {
    await prisma.report.create({
      data: { reporterId, targetType, targetId, ...data },
    });
    return opened();
  } catch (e) {
    if ((e as { code?: string }).code !== "P2002") throw e;
  }
  // 같은 회원의 기존 신고(unique). 처리된 뒤 내용이 바뀌었으면 다시 대기로, 아니면 무시.
  const reopened = await prisma.report.updateMany({
    where: {
      targetType,
      targetId,
      reporterId,
      status: { not: "pending" },
      OR: [{ snapshot: null }, { snapshot: { not: snapshot } }],
    },
    data: {
      ...data,
      status: "pending",
      resolvedAt: null,
      createdAt: new Date(),
    },
  });
  if (reopened.count === 1) return opened();
  return { ok: true, created: false, firstForTarget: false };
}

export type ReportQueueItem = {
  targetType: ReportTargetType;
  targetId: string;
  preview: string; // 댓글 내용 / 글 제목 / 프로필 닉네임
  slug: string; // 연결할 /feed/[slug](프로필은 "")
  bio?: string | null; // 프로필 신고: 지금 소개
  avatarUrl?: string | null; // 프로필 신고: 지금 사진
  authorNickname: string;
  authorId: string | null;
  reportCount: number;
  reasons: ReportReason[];
  firstReportedAt: string; // ISO
  hidden: boolean;
  reportedText: string | null; // 가장 이른 대기 신고의 당시 내용(도입 전 신고는 null)
  editedSinceReport: boolean; // 신고 뒤 내용이 바뀜 — 관리자가 원래 내용으로 판단하게
  details: string[]; // 신고자가 적은 상세 설명(빈 것 제외, 최근 REPORT_DETAILS_SHOWN개) — 예전엔 저장만 되고 아무 화면에도 안 보였다
};

// ── 신고 대상(댓글·회원 글) 공용 로드·요약 ──
const COMMENT_TARGET_SELECT = {
  id: true,
  content: true,
  hiddenAt: true,
  userId: true,
  user: { select: { nickname: true, role: true } },
  feed: { select: { slug: true } },
} as const;
const FEED_TARGET_SELECT = {
  id: true,
  title: true,
  content: true,
  slug: true,
  hiddenAt: true,
  authorId: true,
  author: { select: { nickname: true, role: true } },
} as const;

type CommentTarget = Prisma.CommentGetPayload<{
  select: typeof COMMENT_TARGET_SELECT;
}>;
type FeedTarget = Prisma.FeedGetPayload<{ select: typeof FEED_TARGET_SELECT }>;
const USER_TARGET_SELECT = {
  id: true,
  nickname: true,
  bio: true,
  avatarUrl: true,
} as const;
type UserTarget = Prisma.UserGetPayload<{ select: typeof USER_TARGET_SELECT }>;
// 신고할 수 있는 프로필 = 탈퇴하지 않은 회원(탈퇴하면 처리할 수 없는 대상 — 배지·정리 작업에서 빠진다).
const REPORTABLE_USER = { role: "member", status: { not: "withdrawn" } };

// 관리자 화면에 보일 대상 요약(미리보기·링크·작성자). 큐·숨김 목록 공용.
function commentTarget(c: CommentTarget) {
  return {
    targetType: "comment" as const,
    targetId: c.id,
    preview: c.content,
    slug: c.feed.slug,
    authorNickname: c.user.nickname,
    // 탈퇴 회원은 프로필이 없어 링크 대상에서 제외.
    authorId: c.user.role === "member" ? (c.userId as string | null) : null,
  };
}
function feedTarget(f: FeedTarget) {
  return {
    targetType: "feed" as const,
    targetId: f.id,
    preview: f.title,
    slug: f.slug,
    authorNickname: f.author?.nickname ?? "알 수 없음",
    authorId: f.author?.role === "member" ? f.authorId : null,
  };
}

// 프로필 대상. slug 없음(글이 아님 — 링크는 admin/reports/helpers.targetHref).
function userTarget(u: UserTarget) {
  return {
    targetType: "user" as const,
    targetId: u.id,
    preview: u.nickname,
    slug: "",
    authorNickname: u.nickname,
    authorId: u.id as string | null,
    bio: u.bio,
    avatarUrl: u.avatarUrl,
  };
}

export type ReportTarget =
  | ReturnType<typeof commentTarget>
  | ReturnType<typeof feedTarget>
  | ReturnType<typeof userTarget>;

// 신고 대상 1건의 요약(글 slug·회원 작성자 id는 DB 값). 없으면 null.
// 숨김 처리 후 화면 갱신·작성자 알림이 클라이언트가 보낸 값을 쓰지 않게 한다.
export async function findReportTarget(
  targetType: ReportTargetType,
  targetId: string,
): Promise<ReportTarget | null> {
  if (targetType === "comment") {
    const c = await prisma.comment.findUnique({
      where: { id: targetId },
      select: COMMENT_TARGET_SELECT,
    });
    return c ? commentTarget(c) : null;
  }
  if (targetType === "user") {
    const u = await prisma.user.findFirst({
      where: { id: targetId, ...REPORTABLE_USER },
      select: USER_TARGET_SELECT,
    });
    return u ? userTarget(u) : null;
  }
  const f = await prisma.feed.findUnique({
    where: { id: targetId },
    select: FEED_TARGET_SELECT,
  });
  return f ? feedTarget(f) : null;
}

// 가릴 수 있는 대상(댓글·글). 프로필은 가리지 않고 초기화한다(resetReportedProfile).
export type HideableTargetType = Exclude<ReportTargetType, "user">;

// 대상 숨김 시각 설정/해제(PrismaPromise 반환 — $transaction 안에서도 사용).
function setTargetHidden(
  targetType: HideableTargetType,
  targetId: string,
  hiddenAt: Date | null,
) {
  return targetType === "comment"
    ? prisma.comment.update({ where: { id: targetId }, data: { hiddenAt } })
    : prisma.feed.update({ where: { id: targetId }, data: { hiddenAt } });
}

// 관리자 큐: pending 신고를 대상별로 묶어 미리보기·신고 수·사유와 함께 반환.
const REPORT_DETAILS_SHOWN = 3;

export async function listReportQueue(): Promise<ReportQueueItem[]> {
  const pend = await prisma.report.findMany({
    where: { status: "pending" },
    orderBy: { createdAt: "asc" },
    select: {
      targetType: true,
      targetId: true,
      reason: true,
      createdAt: true,
      snapshot: true,
      detail: true,
    },
  });
  if (pend.length === 0) return [];

  // 대상별 집계(신고 수·사유 집합·최초 신고 시각).
  type Agg = {
    targetType: ReportTargetType;
    targetId: string;
    count: number;
    reasons: Set<ReportReason>;
    firstReportedAt: Date;
    snapshot: string | null;
    details: string[];
  };
  const byKey = new Map<string, Agg>();
  for (const r of pend) {
    const key = `${r.targetType}:${r.targetId}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.count += 1;
      existing.reasons.add(r.reason as ReportReason);
      if (r.detail) existing.details.push(r.detail);
    } else {
      byKey.set(key, {
        targetType: r.targetType as ReportTargetType,
        targetId: r.targetId,
        count: 1,
        reasons: new Set([r.reason as ReportReason]),
        firstReportedAt: r.createdAt,
        snapshot: r.snapshot,
        details: r.detail ? [r.detail] : [],
      });
    }
  }

  // 대상 본문/제목·작성자·숨김 여부 일괄 로드.
  const commentIds = [...byKey.values()]
    .filter((a) => a.targetType === "comment")
    .map((a) => a.targetId);
  const feedIds = [...byKey.values()]
    .filter((a) => a.targetType === "feed")
    .map((a) => a.targetId);
  const userIds = [...byKey.values()]
    .filter((a) => a.targetType === "user")
    .map((a) => a.targetId);

  const [comments, feeds, users] = await Promise.all([
    commentIds.length
      ? prisma.comment.findMany({
          where: { id: { in: commentIds } },
          select: COMMENT_TARGET_SELECT,
        })
      : [],
    feedIds.length
      ? prisma.feed.findMany({
          where: { id: { in: feedIds } },
          select: FEED_TARGET_SELECT,
        })
      : [],
    userIds.length
      ? prisma.user.findMany({
          where: { id: { in: userIds }, ...REPORTABLE_USER },
          select: USER_TARGET_SELECT,
        })
      : [],
  ]);
  const commentMap = new Map(comments.map((c) => [c.id, c]));
  const feedMap = new Map(feeds.map((f) => [f.id, f]));
  const userMap = new Map(users.map((u) => [u.id, u]));

  const items: ReportQueueItem[] = [];
  for (const a of byKey.values()) {
    const c = a.targetType === "comment" ? commentMap.get(a.targetId) : null;
    const f = a.targetType === "feed" ? feedMap.get(a.targetId) : null;
    const u = a.targetType === "user" ? userMap.get(a.targetId) : null;
    const target = c
      ? commentTarget(c)
      : f
        ? feedTarget(f)
        : u
          ? userTarget(u)
          : null;
    if (!target) continue; // 대상이 사라짐(하드 삭제·탈퇴 등)
    const current = u ? profileSnapshot(u) : reportSnapshot((c ?? f)!);
    items.push({
      ...target,
      reportCount: a.count,
      reasons: [...a.reasons],
      firstReportedAt: a.firstReportedAt.toISOString(),
      hidden: u ? false : (c ?? f)!.hiddenAt !== null,
      reportedText: a.snapshot,
      editedSinceReport: a.snapshot !== null && a.snapshot !== current,
      details: a.details.slice(-REPORT_DETAILS_SHOWN).reverse(), // 최근 것부터
    });
  }
  // 신고 많은 순 → 오래된 순.
  items.sort(
    (x, y) =>
      y.reportCount - x.reportCount ||
      x.firstReportedAt.localeCompare(y.firstReportedAt),
  );
  return items;
}

// 대상의 대기 신고를 처리 상태로 바꾸고 그 신고자들을 돌려준다(결과 알림 대상). 읽기와 바꾸기를 한 트랜잭션에서 —
// 두 번 누르거나 오래 열어 둔 탭이어도 이미 처리된 신고의 신고자에게 다시 알리지 않게.
async function closePending(
  tx: Prisma.TransactionClient,
  targetType: ReportTargetType,
  targetId: string,
  status: "resolved" | "dismissed",
  now: Date,
): Promise<string[]> {
  const pending = await tx.report.findMany({
    where: { targetType, targetId, status: "pending" },
    select: { id: true, reporterId: true },
  });
  if (pending.length === 0) return [];
  await tx.report.updateMany({
    where: { id: { in: pending.map((r) => r.id) }, status: "pending" },
    data: { status, resolvedAt: now },
  });
  return pending.map((r) => r.reporterId);
}

// 대상을 숨김 처리하고 해당 대상의 pending 신고를 resolved로. reporterIds: 이번에 처리한 신고의 신고자.
export async function hideTarget(
  targetType: HideableTargetType,
  targetId: string,
): Promise<(ReportTarget & { reporterIds: string[] }) | null> {
  const target = await findReportTarget(targetType, targetId);
  if (!target) return null;
  const now = new Date();
  const reporterIds = await prisma.$transaction(async (tx) => {
    if (targetType === "comment")
      await tx.comment.update({
        where: { id: targetId },
        data: { hiddenAt: now },
      });
    else
      await tx.feed.update({
        where: { id: targetId },
        data: { hiddenAt: now },
      });
    return closePending(tx, targetType, targetId, "resolved", now);
  });
  // 회원 글 이미지를 공개 폴더 밖으로(주소만 알면 계속 열리던 것). 실패해도 숨김은 유지 — 하루 정리 작업이 다시 옮긴다.
  if (targetType === "feed")
    await hideFeedImages(targetId).catch(swallow("reports:hide-images"));
  return { ...target, reporterIds };
}

// 숨김 해제(되돌리기). 신고 상태는 유지(이미 resolved).
export async function unhideTarget(
  targetType: HideableTargetType,
  targetId: string,
): Promise<ReportTarget | null> {
  const target = await findReportTarget(targetType, targetId);
  if (!target) return null;
  await setTargetHidden(targetType, targetId, null);
  if (targetType === "feed")
    await restoreFeedImages(targetId).catch(swallow("reports:restore-images"));
  return target;
}

// 신고된 프로필 초기화(관리자): 사진·소개를 지우고 닉네임을 임시 이름(회원 + id 앞 8자)으로, 대기 신고는 처리.
// 프로필은 글처럼 가릴 수 없어(닉네임이 모든 글·댓글에 보인다) 내용을 비운다 — 회원은 내 정보에서 다시 정할 수 있다.
// 돌려주는 값: 이번에 처리한 신고자(결과 알림)·지울 옛 사진 주소. 회원이 없거나 탈퇴했으면 null.
export async function resetReportedProfile(userId: string): Promise<{
  reporterIds: string[];
  oldAvatarUrl: string | null;
  oldNickname: string;
} | null> {
  const u = await prisma.user.findFirst({
    where: { id: userId, ...REPORTABLE_USER },
    select: { nickname: true, avatarUrl: true },
  });
  if (!u) return null;
  // 보통은 id 앞 8자, 그 이름을 이미 누가 쓰면(예약 전 가입 등 — 지금은 회원이 못 고르는 형식) id 전체,
  // 그래도 겹치면 무작위 값으로(마지막 후보는 반드시 다른 이름).
  const hex = userId.replace(/-/g, "");
  const candidates = [
    ...new Set([hex.slice(0, 8), hex]),
    randomUUID().replace(/-/g, ""),
  ];
  for (const [i, suffix] of candidates.entries()) {
    const last = i === candidates.length - 1;
    const nickname = `회원${suffix}`;
    try {
      const reporterIds = await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: userId },
          data: {
            nickname,
            nicknameKey: nicknameKey(nickname),
            bio: null,
            avatarUrl: null,
          },
        });
        return closePending(tx, "user", userId, "resolved", new Date());
      });
      return {
        reporterIds,
        oldAvatarUrl: u.avatarUrl,
        oldNickname: u.nickname,
      };
    } catch (e) {
      if ((e as { code?: string }).code !== "P2002" || last) throw e;
    }
  }
  return null;
}

// 신고 기각(숨김 없이 pending → dismissed). 이번에 기각한 신고의 신고자를 돌려준다(결과 알림 대상).
export async function dismissReports(
  targetType: ReportTargetType,
  targetId: string,
): Promise<string[]> {
  return prisma.$transaction((tx) =>
    closePending(tx, targetType, targetId, "dismissed", new Date()),
  );
}

// 대상이 지워졌을 때 그 대상의 대기 신고를 닫는다(기각 처리). 예전엔 남아서 관리자 배지가 영원히 틀렸다.
export async function closeReportsFor(
  targetType: ReportTargetType,
  targetIds: string[],
): Promise<number> {
  if (targetIds.length === 0) return 0;
  const { count } = await prisma.report.updateMany({
    where: { targetType, targetId: { in: targetIds }, status: "pending" },
    data: { status: "dismissed", resolvedAt: new Date() },
  });
  return count;
}

// 대기 신고가 걸린 대상 중 더는 없는 것(완전 삭제·삭제 표시된 댓글, 지워진 글). 대상별 키 "type:id".
async function goneTargets(
  groups: { targetType: string; targetId: string }[],
): Promise<Set<string>> {
  const ids = (t: string) =>
    groups.filter((g) => g.targetType === t).map((g) => g.targetId);
  const [comments, feeds, users] = await Promise.all([
    prisma.comment.findMany({
      where: { id: { in: ids("comment") }, deletedAt: null },
      select: { id: true },
    }),
    prisma.feed.findMany({
      where: { id: { in: ids("feed") } },
      select: { id: true },
    }),
    prisma.user.findMany({
      where: { id: { in: ids("user") }, ...REPORTABLE_USER },
      select: { id: true },
    }),
  ]);
  const alive = new Set([
    ...comments.map((c) => `comment:${c.id}`),
    ...feeds.map((f) => `feed:${f.id}`),
    ...users.map((u) => `user:${u.id}`),
  ]);
  return new Set(
    groups
      .map((g) => `${g.targetType}:${g.targetId}`)
      .filter((k) => !alive.has(k)),
  );
}

function pendingTargetGroups() {
  return prisma.report.groupBy({
    by: ["targetType", "targetId"],
    where: { status: "pending" },
  });
}

// 관리자 탭 배지: pending 신고가 걸린 고유 대상 수(지워진 대상 제외 — 처리할 수 없으니).
export async function countPendingReportTargets(): Promise<number> {
  const groups = await pendingTargetGroups();
  if (groups.length === 0) return 0;
  return groups.length - (await goneTargets(groups)).size;
}

// 지워진 대상에 남은 대기 신고를 닫는다(글 삭제로 함께 지워진 댓글, 탈퇴로 지워진 글 등 — 하루 1회 보존 정리).
// 닫은 신고 수.
export async function closeOrphanReports(): Promise<number> {
  const groups = await pendingTargetGroups();
  if (groups.length === 0) return 0;
  let closed = 0;
  for (const key of await goneTargets(groups)) {
    const [type, id] = key.split(":") as [ReportTargetType, string];
    closed += await closeReportsFor(type, [id]);
  }
  return closed;
}

// 가려진(hiddenAt) 댓글 + 회원 글 수(신고 탭 라벨용).
export async function countHiddenTargets(): Promise<number> {
  const [comments, feeds] = await Promise.all([
    prisma.comment.count({ where: { hiddenAt: { not: null } } }),
    prisma.feed.count({
      where: { hiddenAt: { not: null }, authorId: { not: null } },
    }),
  ]);
  return comments + feeds;
}

export type HiddenTargetItem = {
  targetType: ReportTargetType;
  targetId: string;
  preview: string;
  slug: string;
  authorNickname: string;
  authorId: string | null;
  hiddenAt: string; // ISO
};

// 현재 가려진(hiddenAt) 댓글·회원 글 — 관리자가 숨김 해제(복구)하는 목록.
export async function listHiddenTargets(): Promise<HiddenTargetItem[]> {
  const [comments, feeds] = await Promise.all([
    prisma.comment.findMany({
      where: { hiddenAt: { not: null } },
      orderBy: { hiddenAt: "desc" },
      select: COMMENT_TARGET_SELECT,
    }),
    prisma.feed.findMany({
      where: { hiddenAt: { not: null }, authorId: { not: null } },
      orderBy: { hiddenAt: "desc" },
      select: FEED_TARGET_SELECT,
    }),
  ]);
  const items: HiddenTargetItem[] = [
    ...comments.map((c) => ({
      ...commentTarget(c),
      hiddenAt: c.hiddenAt!.toISOString(),
    })),
    ...feeds.map((f) => ({
      ...feedTarget(f),
      hiddenAt: f.hiddenAt!.toISOString(),
    })),
  ];
  items.sort((a, b) => b.hiddenAt.localeCompare(a.hiddenAt));
  return items;
}
