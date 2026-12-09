import { FormSkeleton, PageLoading, TitleBar } from "@/app/ui/page-loading";

// 계정 하위 화면 전체(설정·내 글·저장한 글·비밀번호 등) 공용.
export default function Loading() {
  return (
    <PageLoading label="계정" layout="narrow">
      <TitleBar />
      <FormSkeleton />
    </PageLoading>
  );
}
