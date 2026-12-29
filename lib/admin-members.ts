import "server-only";
import { prisma } from "@/lib/prisma";
import { ADMIN_PAGE_SIZE, pageWindow } from "@/lib/pagination";

// 관리자 회원 상세: 한 회원의 정보·활동 요약과 글·댓글 목록(숨김·임시저장·삭제 포함 — 검토용).

// 관리자 시스템 계정(role admin)은 회원이 아니라 제외. 탈퇴 회원은 남은 글·댓글 검토를 위해 포함.
const MEMBER_ROLES = ["member", "withdrawn"];

export async function getMemberDetail(userId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, role: { in: MEMBER_ROLES } },
    select: {
      id: true,
      email: true,
      nickname: true,
      bio: true,
      status: true,
      role: true,
      createdAt: true,
      withdrawnAt: true,
    },
  });
  if (!user) return null;
  const [
    posts,
    drafts,
    hiddenPosts,
    comments,
    hiddenComments,
    followers,
    following,
    reports,
  ] = await Promise.all([
    prisma.feed.count({ where: { authorId: userId, status: "published" } }),
    prisma.feed.count({ where: { authorId: userId, status: "draft" } }),
    prisma.feed.count({ where: { authorId: userId, hiddenAt: { not: null } } }),
    prisma.comment.count({ where: { userId, deletedAt: null } }),
    prisma.comment.count({
      where: { userId, deletedAt: null, hiddenAt: { not: null } },
    }),
    prisma.follow.count({ where: { followingId: userId } }),
    prisma.follow.count({ where: { followerId: userId } }),
    // 이 회원의 글·댓글이 받은 신고(처리 상태 무관) — 대상 id 목록을 끌어오지 않고 하위 쿼리 한 번.
    prisma.$queryRaw<{ n: bigint | number }[]>`
      SELECT count(*) AS n FROM "Report" r
      WHERE (r."targetType" = 'feed' AND r."targetId" IN (SELECT id FROM "Feed" WHERE "authorId" = ${userId}))
         OR (r."targetType" = 'comment' AND r."targetId" IN (SELECT id FROM "Comment" WHERE "userId" = ${userId}))`,
  ]);
  return {
    ...user,
    stats: {
      posts,
      drafts,
      hiddenPosts,
      comments,
      hiddenComments,
      followers,
      following,
      reportsReceived: Number(reports[0]?.n ?? 0),
    },
  };
}

export type MemberDetail = NonNullable<
  Awaited<ReturnType<typeof getMemberDetail>>
>;

// 관리자 회원 상세용: 회원의 글(임시저장·숨김 포함) 최신순. 공개 프로필용은 lib/member-posts의 listMemberPosts.
export async function listMemberPostsForAdmin(
  userId: string,
  page: number,
  pageSize = ADMIN_PAGE_SIZE,
) {
  const { skip, take } = pageWindow(page, pageSize);
  const where = { authorId: userId };
  const [items, total] = await Promise.all([
    prisma.feed.findMany({
      where,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        slug: true,
        title: true,
        status: true,
        hiddenAt: true,
        publishedAt: true,
        createdAt: true,
      },
      skip,
      take,
    }),
    prisma.feed.count({ where }),
  ]);
  // 글별 댓글 수는 이 페이지 글만 센다 — 관계 개수(_count)는 Prisma가 사이트 전체 댓글을 집계했다.
  const counts = items.length
    ? await prisma.comment.groupBy({
        by: ["feedId"],
        where: { feedId: { in: items.map((f) => f.id) } },
        _count: { _all: true },
      })
    : [];
  const byFeed = new Map(counts.map((c) => [c.feedId, c._count._all]));
  return {
    items: items.map((f) => ({
      ...f,
      _count: { comments: byFeed.get(f.id) ?? 0 },
    })),
    total,
    pageSize: take,
  };
}

// 회원의 댓글(삭제·숨김 포함 — 상태 표시) 최신순 + 달린 글.
export async function listMemberComments(
  userId: string,
  page: number,
  pageSize = ADMIN_PAGE_SIZE,
) {
  const { skip, take } = pageWindow(page, pageSize);
  const where = { userId };
  const [items, total] = await Promise.all([
    prisma.comment.findMany({
      where,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        content: true,
        createdAt: true,
        hiddenAt: true,
        deletedAt: true,
        feed: { select: { slug: true, title: true } },
      },
      skip,
      take,
    }),
    prisma.comment.count({ where }),
  ]);
  return { items, total, pageSize: take };
}

// 사이트 전체 최근 댓글(관리자 — /admin/comments). 신고를 기다리지 않고 새 댓글을 훑어 문제를 찾고 바로 숨기게.
// 숨김·작성자 삭제 댓글도 표시(상태 배지). 예전엔 회원 상세에서 회원별로만 볼 수 있었다.
export async function listRecentComments(
  page: number,
  pageSize = ADMIN_PAGE_SIZE,
) {
  const { skip, take } = pageWindow(page, pageSize);
  const [items, total] = await Promise.all([
    prisma.comment.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        content: true,
        createdAt: true,
        hiddenAt: true,
        deletedAt: true,
        user: { select: { id: true, nickname: true, role: true } },
        feed: { select: { slug: true, title: true } },
      },
      skip,
      take,
    }),
    prisma.comment.count(),
  ]);
  return { items, total, pageSize: take };
}
