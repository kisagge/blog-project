import { ArticleSkeleton, PageLoading } from "@/app/ui/page-loading";

export default function Loading() {
  return (
    <PageLoading label="글">
      <ArticleSkeleton />
    </PageLoading>
  );
}
