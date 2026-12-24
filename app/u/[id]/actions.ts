"use server";
import { z } from "zod";
import { guardPublicAccess } from "@/lib/site-config";
import { getViewerRole } from "@/lib/dal";
import { safeSkip } from "@/lib/feeds";
import { listMemberPosts, MEMBER_POSTS_PAGE_SIZE } from "@/lib/member-posts";
import {
  getCommentsByUser,
  MEMBER_COMMENTS_PAGE_SIZE,
  type UserCommentItem,
} from "@/lib/comments";

export type MemberPostRow = {
  id: string;
  slug: string;
  title: string;
  viewCount: number;
};
type Page = { items: MemberPostRow[]; hasMore: boolean };
const EMPTY: Page = { items: [], hasMore: false };

// 프로필 작성 글 다음 쪽(더보기). 프로필이 회원 전용이라 비회원은 빈 결과.
// 누구나 부를 수 있는 공개 서버 액션이라 인자 형식을 검사하고 위치 값은 범위 안으로.
const AuthorId = z.string().min(1).max(64);

export async function loadMemberPosts(
  authorId: string,
  skip: number,
): Promise<Page> {
  await guardPublicAccess();
  const id = AuthorId.safeParse(authorId);
  if (!id.success || (await getViewerRole()) === "anon") return EMPTY;
  const { items, hasMore } = await listMemberPosts(
    id.data,
    safeSkip(skip),
    MEMBER_POSTS_PAGE_SIZE,
  );
  return {
    items: items.map(({ id, slug, title, viewCount }) => ({
      id,
      slug,
      title,
      viewCount,
    })),
    hasMore,
  };
}

// 프로필 댓글 다음 쪽(더보기). 작성 글과 같은 규칙(회원 전용·인자 검사·위치 값 범위).
type CommentPage = { items: UserCommentItem[]; hasMore: boolean };

export async function loadMemberComments(
  authorId: string,
  skip: number,
): Promise<CommentPage> {
  await guardPublicAccess();
  const id = AuthorId.safeParse(authorId);
  if (!id.success || (await getViewerRole()) === "anon")
    return { items: [], hasMore: false };
  return getCommentsByUser(id.data, MEMBER_COMMENTS_PAGE_SIZE, safeSkip(skip));
}
