import { ListSkeleton, PageLoading, TitleBar } from "@/app/ui/page-loading";

export default function Loading() {
  return (
    <PageLoading label="던파 캐릭터">
      <TitleBar />
      <ListSkeleton />
    </PageLoading>
  );
}
