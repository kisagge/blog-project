"use server";
import { verifySession } from "@/lib/dal";
import { findFeedLinkProblems } from "@/lib/feeds";

// 관리자 글 편집기의 링크 점검: 본문의 /feed/<slug> 중 없는 글·게시 전 글. 회원 편집기엔 두지 않는다
// (비공개 글이 있는지가 드러나지 않게).
export async function checkFeedLinksAction(slugs: string[]) {
  await verifySession();
  const clean = (Array.isArray(slugs) ? slugs : [])
    .filter((s): s is string => typeof s === "string")
    .slice(0, 50);
  return findFeedLinkProblems(clean);
}
