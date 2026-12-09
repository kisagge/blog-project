import { ListSkeleton, PageLoading, TitleBar } from "@/app/ui/page-loading";

export default function Loading() {
  return (
    <PageLoading label="아카이브">
      <TitleBar />
      <ListSkeleton />
    </PageLoading>
  );
}
