import { ListSkeleton, PageLoading, TitleBar } from "@/app/ui/page-loading";

export default function Loading() {
  return (
    <PageLoading label="알림">
      <TitleBar />
      <ListSkeleton />
    </PageLoading>
  );
}
