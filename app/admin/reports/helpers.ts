import { commentPermalink } from "@/lib/share";

// 댓글은 해당 댓글로 딥링크(?c=), 글은 상세로, 프로필은 관리자 회원 상세로(차단 등 조치도 거기서).
export function targetHref(targetType: string, slug: string, targetId: string) {
  if (targetType === "user") return `/admin/members/${targetId}`;
  return targetType === "comment"
    ? commentPermalink(slug, targetId)
    : `/feed/${slug}`;
}

export const TARGET_LABEL: Record<string, string> = {
  comment: "댓글",
  feed: "글",
  user: "프로필",
};
