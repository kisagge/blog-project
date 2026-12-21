import "server-only";
// web-push 4는 ESM이라 기본 내보내기가 없다 — 이름으로 가져온다.
import { sendNotification, setVapidDetails } from "web-push";
import { prisma } from "@/lib/prisma";
import { swallow } from "@/lib/log";
import { isAllowedPushEndpoint } from "@/lib/push-endpoint";
import { SITE_ORIGIN } from "@/lib/share";

// 회원당 보관할 구독 수(기기·브라우저별 1개). 넘치면 오래된 것부터 정리 — 무한 누적·발송 폭증 방지.
export const MAX_SUBSCRIPTIONS = 10;

let configured = false;
function configure(): boolean {
  if (configured) return true;
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || SITE_ORIGIN;
  if (!pub || !priv) return false;
  setVapidDetails(subject, pub, priv);
  configured = true;
  return true;
}

type Sub = { endpoint: string; keys: { p256dh: string; auth: string } };

export async function saveSubscription(userId: string, sub: Sub) {
  // 지금 세션 버전을 함께 남긴다 — 버전이 오르면(비번 변경·다른 기기 로그아웃) 이 구독은 무효(sendToSubs)
  const owner = await prisma.user.findUnique({
    where: { id: userId },
    select: { sessionVersion: true },
  });
  const sessionVersion = owner?.sessionVersion ?? 0;
  await prisma.pushSubscription.upsert({
    where: { endpoint: sub.endpoint },
    update: {
      userId,
      p256dh: sub.keys.p256dh,
      auth: sub.keys.auth,
      sessionVersion,
    },
    create: {
      userId,
      endpoint: sub.endpoint,
      p256dh: sub.keys.p256dh,
      auth: sub.keys.auth,
      sessionVersion,
    },
  });
  const stale = await prisma.pushSubscription.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    skip: MAX_SUBSCRIPTIONS,
    select: { id: true },
  });
  if (stale.length > 0)
    await prisma.pushSubscription.deleteMany({
      where: { id: { in: stale.map((s) => s.id) } },
    });
}

// 본인 구독만 삭제(endpoint만으로 지우면 남의 구독도 지울 수 있음).
export async function removeSubscription(userId: string, endpoint: string) {
  await prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
}

// tag: 같은 tag의 알림은 기기에서 이전 것을 교체(묶은 알림 — 쌓이지 않게)
type Payload = { title: string; body: string; url?: string; tag?: string };

type StoredSub = {
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  sessionVersion: number;
  user: { sessionVersion: number; status: string };
};

// 발송 대상 구독(받는 회원의 지금 세션 버전·상태와 함께). 예전엔 로그아웃·비밀번호 변경·다른 기기 로그아웃·차단 뒤에도
// 구독이 남아, 잃어버린 폰·공용 PC에 회원 전용 글 제목·닉네임이 담긴 알림이 계속 떴다.
function findSubs(where: { userId: string } | { userId: { in: string[] } }) {
  return prisma.pushSubscription.findMany({
    where,
    include: { user: { select: { sessionVersion: true, status: true } } },
  });
}

// 동시에 보내는 푸시 요청 수 상한. 예전엔 구독 전부를 한꺼번에 보내(블로그 새 글 알림은 회원 수만큼)
// 연결·메모리가 한순간에 몰렸다.
export const PUSH_CONCURRENCY = 10;
// 푸시 한 건의 시간 제한. 없으면 응답하지 않는 푸시 서버가 동시 전송 자리를 하나씩 붙잡아 회원 전체 대상
// 알림(블로그 새 글)이 멈췄다. 초과는 상태 코드가 없어 만료로 보지 않는다(구독은 남기고 건너뜀).
export const PUSH_TIMEOUT_MS = 10_000;

// items를 최대 limit개씩 동시에 처리(앞의 것이 끝나는 대로 다음 것을).
async function eachLimited<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>,
) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
}

// 구독 목록에 동시성 상한을 두고 전송(개별 실패 격리 + 만료 구독 일괄 정리). sendToUser·sendToUsers·sendEach 공용.
// payloadOf: 구독(받는 회원)별 내용 — 회원마다 문구가 다른 묶음 알림용.
async function sendToSubs(
  subs: StoredSub[],
  payloadOf: (s: StoredSub) => Payload,
) {
  // 보내지 않고 지울 구독: 검증 도입 전에 저장된 비허용 endpoint(SSRF 방지), 구독 뒤 세션 버전이 오른 것
  // (비밀번호 변경·다른 기기 로그아웃·재설정), 받는 회원이 승인 상태가 아닌 것(차단 등).
  const usable = (s: StoredSub) =>
    isAllowedPushEndpoint(s.endpoint) &&
    s.sessionVersion === s.user.sessionVersion &&
    s.user.status === "approved";
  const dead = subs.filter((s) => !usable(s)).map((s) => s.endpoint);
  await eachLimited(subs.filter(usable), PUSH_CONCURRENCY, async (s) => {
    try {
      await sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payloadOf(s)),
        { timeout: PUSH_TIMEOUT_MS },
      );
    } catch (e) {
      const code = (e as { statusCode?: number })?.statusCode;
      if (code === 404 || code === 410) dead.push(s.endpoint); // 만료/무효 → 일괄 삭제 대상
    }
  });
  // 죽은 구독은 건별이 아니라 한 번에 삭제(쿼리 1개).
  if (dead.length > 0) {
    await prisma.pushSubscription
      .deleteMany({ where: { endpoint: { in: dead } } })
      .catch(swallow("push:cleanup"));
  }
}

export async function sendToUser(userId: string, payload: Payload) {
  if (!configure()) return;
  const subs = await findSubs({ userId });
  await sendToSubs(subs, () => payload);
}

// 여러 회원에게 한 번에(N+1 회피): 구독을 in 한 번에 조회 후 병렬 전송.
export async function sendToUsers(userIds: string[], payload: Payload) {
  if (!configure() || userIds.length === 0) return;
  const subs = await findSubs({ userId: { in: userIds } });
  await sendToSubs(subs, () => payload);
}

// 회원마다 다른 내용을 한 번에(묶은 멘션 알림 — 받는 사람마다 "외 N명"이 다름). 구독 조회는 대상 수와 무관하게 한 번.
export async function sendEach(items: { userId: string; payload: Payload }[]) {
  if (!configure() || items.length === 0) return;
  const byUser = new Map(items.map((i) => [i.userId, i.payload]));
  const subs = await findSubs({ userId: { in: [...byUser.keys()] } });
  await sendToSubs(subs, (s) => byUser.get(s.userId)!);
}
