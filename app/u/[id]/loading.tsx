import { PageLoading, ProfileSkeleton } from "@/app/ui/page-loading";

export default function Loading() {
  return (
    <PageLoading label="프로필" layout="narrow">
      <ProfileSkeleton />
    </PageLoading>
  );
}
