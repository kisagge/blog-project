import { ListSkeleton, PageLoading, TitleBar } from "@/app/ui/page-loading";

export default function Loading() {
  return (
    <PageLoading label="시리즈">
      <TitleBar />
      <ListSkeleton />
    </PageLoading>
  );
}
