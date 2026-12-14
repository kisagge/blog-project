import { ListSkeleton, PageLoading, TitleBar } from "@/app/ui/page-loading";

export default function Loading() {
  return (
    <PageLoading label="검색 결과">
      <TitleBar />
      <ListSkeleton />
    </PageLoading>
  );
}
