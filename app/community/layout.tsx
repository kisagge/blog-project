import { guardPublicAccess } from "@/lib/site-config";

// /community 공개 접근 가드(점검 모드 시 비어드민은 /maintenance로). 로딩 화면(loading.tsx) 경계 밖이라
// 깔끔한 307 — 페이지에서만 막으면 로딩 화면이 먼저 나가 200 + 화면 안 이동이 된다. 페이지도 각자 가드(병렬 렌더).
export default async function CommunityLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardPublicAccess();
  return children;
}
