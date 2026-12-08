import { ListSkeleton, PageLoading, TitleBar } from "@/app/ui/page-loading";

// 관리자 하위 화면 공용 — 관리자 메뉴(레이아웃)는 그대로 두고 본문 자리만.
export default function Loading() {
  return (
    <PageLoading label="관리자 화면" layout="inset">
      <TitleBar />
      <ListSkeleton rows={5} />
    </PageLoading>
  );
}
