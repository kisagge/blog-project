import { ListSkeleton, PageLoading, TitleBar } from "@/app/ui/page-loading";

export default function Loading() {
  return (
    <PageLoading label="태그">
      <TitleBar />
      <ListSkeleton />
    </PageLoading>
  );
}
