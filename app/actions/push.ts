"use server";
import { getMemberSession, getSession } from "@/lib/dal";
import { getAdminUser } from "@/lib/admin-user";
import { saveSubscription, removeSubscription } from "@/lib/push";
import { PushSubscriptionSchema } from "@/lib/validation";
import { allowAction } from "@/lib/rate-limit";

type Sub = { endpoint: string; keys: { p256dh: string; auth: string } };

// 푸시를 받을 계정: 회원은 본인, 관리자는 관리자 알림(가입 신청·신고·내 글 댓글)을 받는 시스템 계정 행.
// 예전엔 회원만 구독할 수 있어 관리자는 신고·가입 신청을 휴대폰으로 받을 수 없었다.
async function pushOwnerId(): Promise<string | null> {
  const member = await getMemberSession();
  if (member) return member.userId;
  if ((await getSession())?.role === "admin") return (await getAdminUser()).id;
  return null;
}

// 서버 액션 인자는 클라이언트가 임의로 보낼 수 있어 런타임 검증 필수 — 서버가 endpoint로 직접 요청을
// 보내므로 푸시 서비스 허용 목록 외 주소(내부망 등)는 저장하지 않는다(SSRF 방지).
export async function subscribePush(sub: Sub): Promise<{ ok: boolean }> {
  const ownerId = await pushOwnerId();
  if (!ownerId) return { ok: false };
  if (!allowAction("pushSubscribe", ownerId)) return { ok: false };
  const parsed = PushSubscriptionSchema.safeParse(sub);
  if (!parsed.success) return { ok: false };
  await saveSubscription(ownerId, parsed.data);
  return { ok: true };
}

// 본인 구독만 해제(이전엔 로그인 없이 endpoint만으로 아무 구독이나 지울 수 있었음).
export async function unsubscribePush(
  endpoint: string,
): Promise<{ ok: boolean }> {
  const ownerId = await pushOwnerId();
  if (!ownerId || typeof endpoint !== "string") return { ok: false };
  await removeSubscription(ownerId, endpoint);
  return { ok: true };
}
