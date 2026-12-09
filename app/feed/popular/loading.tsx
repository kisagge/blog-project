import { ListSkeleton, PageLoading, TitleBar } from "@/app/ui/page-loading";

export default function Loading() {
  return (
    <PageLoading label="인기 글">
      <TitleBar />
      <ListSkeleton />
    </PageLoading>
  );
}
