import { ListSkeleton, PageLoading, TitleBar } from "@/app/ui/page-loading";

export default function Loading() {
  return (
    <PageLoading label="커뮤니티">
      <TitleBar />
      <ListSkeleton />
    </PageLoading>
  );
}
