import { ListSkeleton, PageLoading, TitleBar } from "@/app/ui/page-loading";

export default function Loading() {
  return (
    <PageLoading label="팔로잉">
      <TitleBar />
      <ListSkeleton />
    </PageLoading>
  );
}
