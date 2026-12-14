import { guardPublicAccess } from "@/lib/site-config";

// /search 공개 접근 가드(점검 모드 시 비어드민은 /maintenance로). 로딩 화면 경계 밖이라 깔끔한 307 —
// 페이지도 각자 가드(병렬 렌더).
export default async function SearchLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardPublicAccess();
  return children;
}
