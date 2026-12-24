import "server-only";
import type { CommentEvent, FeedEvent } from "@/lib/comments";

// 인메모리 채널 버스(단일 컨테이너 전제 — rate-limit Map과 동형).
// 열린 SSE 연결로 이벤트를 팬아웃. 다중 인스턴스로 확장 시엔 Redis pub/sub 등 외부 버스 필요.
//
// globalThis에 고정: Next App Router는 SSE 라우트 핸들러(구독)와 서버 액션(발행)을
// 서로 다른 서버 번들/모듈 인스턴스로 평가할 수 있어, 평범한 모듈 레벨 Map이면
// publish와 subscribe가 다른 Map을 보게 돼 이벤트가 전달되지 않는다(운영 빌드에서 발현).
// prisma(lib/prisma.ts)와 동일한 globalThis 싱글톤 패턴으로 프로세스 전역 단일 인스턴스 보장.
type Channels = Map<string, Set<(data: unknown) => void>>;
const g = globalThis as unknown as { __eventChannels?: Channels };
const channels: Channels = (g.__eventChannels ??= new Map());

function subscribe(channel: string, cb: (data: unknown) => void): () => void {
  let set = channels.get(channel);
  if (!set) channels.set(channel, (set = new Set()));
  set.add(cb);
  return () => {
    const s = channels.get(channel);
    if (!s) return;
    s.delete(cb);
    if (s.size === 0) channels.delete(channel);
  };
}

function publish(channel: string, data: unknown): void {
  channels.get(channel)?.forEach((cb) => cb(data));
}

// ── 알림 미읽음 수(per-user) ──
export function subscribeUnread(
  userId: string,
  cb: (unread: number) => void,
): () => void {
  return subscribe(`user:${userId}`, (d) => cb(d as number));
}
export function publishUnread(userId: string, unread: number): void {
  publish(`user:${userId}`, unread);
}
// 이 회원의 미읽음 수를 받을 열린 탭(SSE)이 있는지 — 없으면 굳이 세지 않는다.
export function hasUnreadSubscribers(userId: string): boolean {
  return channels.has(`user:${userId}`);
}

// ── 피드 이벤트(per-feed): 댓글·댓글 좋아요/리액션 + 글 좋아요/리액션을 같은 `feed:{id}` 채널로 ──
// 구독은 union(FeedEvent)으로 받고(라우트가 그대로 전달), 발행은 종류별 헬퍼로.
export function subscribeFeed(
  feedId: string,
  cb: (ev: FeedEvent) => void,
): () => void {
  return subscribe(`feed:${feedId}`, (d) => cb(d as FeedEvent));
}
export function publishComment(feedId: string, ev: CommentEvent): void {
  publish(`feed:${feedId}`, ev);
}
export function publishFeedLike(feedId: string, count: number): void {
  publish(`feed:${feedId}`, { kind: "feedLike", count });
}
export function publishFeedReaction(
  feedId: string,
  emoji: string,
  count: number,
): void {
  publish(`feed:${feedId}`, { kind: "feedReaction", emoji, count });
}

// ── 미처리 신고 수(관리자 단일 채널) ──
export function subscribeReports(cb: (count: number) => void): () => void {
  return subscribe("reports", (d) => cb(d as number));
}
export function publishReports(count: number): void {
  publish("reports", count);
}
