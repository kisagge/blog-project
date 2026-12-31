import "server-only";
import { prisma } from "@/lib/prisma";
import { visibleFeedWhere } from "@/lib/feed-access";

// 회원 내 데이터 내려받기(JSON 하나): 프로필, 내 글(마크다운 원문·상태·공개 범위·태그), 내 댓글(지운 건 빼고
// 가려진 건 표시), 저장한 글. 다른 글의 제목·주소는 지금 내가 볼 수 있는 글(또는 내 글)만 — 그새 비공개가 된 글의
// 제목이 새지 않게. 탈퇴 전에 챙겨 갈 수 있게(탈퇴하면 프로필·저장한 글은 지워진다).
export async function buildMemberExport(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { email: true, nickname: true, bio: true, createdAt: true },
  });
  const [posts, comments, bookmarks] = await Promise.all([
    prisma.feed.findMany({
      where: { authorId: userId },
      orderBy: { createdAt: "asc" },
      select: {
        title: true,
        slug: true,
        summary: true,
        content: true,
        status: true,
        visibility: true,
        createdAt: true,
        publishedAt: true,
        editedAt: true,
        feedTags: { select: { tag: { select: { name: true } } } },
      },
    }),
    prisma.comment.findMany({
      where: { userId, deletedAt: null },
      orderBy: { createdAt: "asc" },
      select: {
        content: true,
        createdAt: true,
        editedAt: true,
        hiddenAt: true,
        parentId: true,
        feedId: true,
      },
    }),
    prisma.bookmark.findMany({
      where: { userId, feed: visibleFeedWhere("member") },
      orderBy: { createdAt: "asc" },
      select: {
        createdAt: true,
        feed: { select: { title: true, slug: true } },
      },
    }),
  ]);
  // 댓글을 단 글 중 지금 볼 수 있는 글(또는 내 글)만 제목·주소
  const feedIds = [...new Set(comments.map((c) => c.feedId))];
  const visible = await prisma.feed.findMany({
    where: {
      id: { in: feedIds },
      OR: [visibleFeedWhere("member"), { authorId: userId }],
    },
    select: { id: true, title: true, slug: true },
  });
  const postOf = new Map(visible.map((f) => [f.id, f]));
  return {
    exportedAt: new Date().toISOString(),
    profile: user,
    posts: posts.map(({ feedTags, ...p }) => ({
      ...p,
      tags: feedTags.map((t) => t.tag.name),
    })),
    comments: comments.map((c) => {
      const f = postOf.get(c.feedId);
      return {
        content: c.content,
        createdAt: c.createdAt,
        editedAt: c.editedAt,
        hidden: c.hiddenAt !== null, // 신고로 가려짐(내가 쓴 내용은 그대로 담는다)
        reply: c.parentId !== null,
        post: f ? { title: f.title, slug: f.slug } : null,
      };
    }),
    bookmarks: bookmarks.map((b) => ({ ...b.feed, savedAt: b.createdAt })),
  };
}
