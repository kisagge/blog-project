import { guardPublicAccess } from "@/lib/site-config";
import FollowListPage, { pageParam } from "../follow-list-page";

// 회원 전용 목록이라 색인 제외.
export const metadata = { title: "팔로잉", robots: { index: false } };

export default async function FollowingListPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  // 레이아웃 가드는 페이지 렌더를 막지 못한다(병렬 렌더) → 페이지에서도 가드(maintenance-guard.test).
  await guardPublicAccess();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  return FollowListPage({ id, kind: "following", page: pageParam(sp.page) });
}
