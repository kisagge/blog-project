import { ListSkeleton, PageLoading, TitleBar } from "@/app/ui/page-loading";

export default function Loading() {
  return (
    <PageLoading label="피드">
      <TitleBar />
      <ListSkeleton />
    </PageLoading>
  );
}
