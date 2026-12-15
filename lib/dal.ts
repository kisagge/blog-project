import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { decrypt, SESSION_COOKIE, type SessionPayload } from "@/lib/jwt";

type MemberSession = Extract<SessionPayload, { role: "member" }>;
import { prisma } from "@/lib/prisma";
import { getAdminSessionVersion } from "@/lib/admin-user";
import { adminCredentialFingerprint } from "@/lib/admin-credential";
import type { ViewerRole } from "@/lib/visibility";

// 토큰 + DB 상태(회원: 버전·상태, 관리자: 버전·자격증명 지문)를 요청당 1회 확인. JWT만 믿으면 차단·비번 재설정 후에도
// 남은 토큰으로 최대 7일 회원 글을 볼 수 있었다 → 회원 행이 없거나 세션 버전이 다르면 세션 무효.
const verifiedSession = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const s = await decrypt(token);
  if (s?.role === "admin") {
    // 관리자: env 자격증명이 바뀌었거나(지문 불일치·옛 토큰) "모든 기기 로그아웃"으로 버전이 올랐으면 무효.
    const valid =
      s.kf === adminCredentialFingerprint(process.env) &&
      (s.sv ?? 0) === (await getAdminSessionVersion());
    return { session: valid ? s : undefined, status: null };
  }
  if (s?.role !== "member") return { session: s, status: null };
  const u = await prisma.user.findUnique({
    where: { id: s.userId },
    select: { sessionVersion: true, status: true, nickname: true },
  });
  if (!u || u.sessionVersion !== (s.sv ?? 0))
    return { session: undefined, status: null };
  // 닉네임은 토큰이 아니라 DB 값 — 토큰의 닉네임은 로그인한 순간의 것이라, 다른 기기에서 닉네임을 바꾸면
  // 이 기기에서 쓴 댓글의 알림·실시간 이벤트에 옛 닉네임이 나갔다(그 닉네임을 새로 가져간 회원을 사칭하는 꼴).
  return { session: { ...s, nickname: u.nickname }, status: u.status };
});

// 승인(approved) 상태의 회원 세션인지 — 뷰어 권한·회원 가드·차단 판정 공용.
// 타입 술어라 통과하면 session이 회원 세션으로 좁혀진다.
function isApprovedMember(
  session: SessionPayload | undefined,
  status: string | null,
): session is MemberSession {
  return session?.role === "member" && status === "approved";
}

// 세션이 있으면 payload, 없으면 undefined (redirect 안 함). 무효화된 회원 세션은 undefined.
export const getSession = cache(async () => (await verifiedSession()).session);

// 공개 범위 판정용 뷰어 권한. 승인 상태가 아닌 회원(차단 등)은 비로그인과 같다.
export const getViewerRole = cache(async (): Promise<ViewerRole> => {
  const { session, status } = await verifiedSession();
  if (session?.role === "admin") return "admin";
  return isApprovedMember(session, status) ? "member" : "anon";
});

// 관리자 전용 가드: 관리자 세션이 아니면(비로그인·회원 모두) /login으로 redirect
export const verifySession = cache(async () => {
  const session = await getSession();
  if (session?.role !== "admin") redirect("/login");
  return session;
});

// 회원 세션이고 현재도 승인(approved) 상태면 그대로, 아니면 null.
// 차단(blocked)된 회원은 기존 세션이 남아 있어도 즉시 활동 불가. 회원 전용 액션 가드 공용.
export const getMemberSession = cache(async () => {
  const { session, status } = await verifiedSession();
  return isApprovedMember(session, status) ? session : null;
});

// 회원 세션 쿠키는 있으나 현재 승인 상태가 아닌(=차단된) 회원인지. 공유 버튼 숨김 등에 사용.
export const isBlockedMember = cache(async () => {
  const { session, status } = await verifiedSession();
  return session?.role === "member" && !isApprovedMember(session, status);
});
