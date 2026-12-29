import { prisma } from "@/lib/prisma";
import { getViewerRole } from "@/lib/dal";
import { canReadFeed } from "@/lib/feed-access";
import { subscribeFeed } from "@/lib/events";
import { sseEvent, sseResponse } from "@/lib/sse";
import { clientIpKey } from "@/lib/form-guard";
import { getPublicEnabled, maintenanceResponse } from "@/lib/site-config";
import type { ViewerRole } from "@/lib/visibility";

// SSE: 특정 글의 피드 이벤트(댓글 생성·수정·삭제·좋아요·리액션 + 글 좋아요·리액션)를 실시간 전달.
// 접근은 글 상세와 동일하게 게이트.
export const dynamic = "force-dynamic";

// 열린 연결의 재확인 간격. 예전엔 연결할 때 한 번만 검사해, 글이 비공개·회원 공개로 바뀌거나 숨겨지거나
// 점검이 시작돼도 열린 연결로 새 댓글 본문이 계속 나갔다. 뷰어의 로그인 상태 변화(차단·로그아웃)는
// 최대 수명(lib/sse)이 지나 다시 연결할 때 반영된다.
export const FEED_STREAM_RECHECK_MS = 30_000;

// 이 뷰어가 지금도 이 글의 이벤트를 받아도 되는지(글 상세·댓글 액션과 같은 게이트 + 점검 모드).
async function allowed(feedId: string, role: ViewerRole): Promise<boolean> {
  if (role !== "admin" && !(await getPublicEnabled())) return false;
  const feed = await prisma.feed.findUnique({
    where: { id: feedId },
    select: { visibility: true, status: true, hiddenAt: true },
  });
  return !!feed && canReadFeed(feed, role);
}

export async function GET(req: Request) {
  const feedId = new URL(req.url).searchParams.get("feed");
  if (!feedId) return new Response("Bad Request", { status: 400 });

  const role = await getViewerRole();
  // 점검 중엔 비관리자 구독 불가(페이지 가드를 거치지 않는 라우트라 따로 막는다).
  if (role !== "admin" && !(await getPublicEnabled()))
    return maintenanceResponse();
  const feed = await prisma.feed.findUnique({
    where: { id: feedId },
    select: { visibility: true, status: true, hiddenAt: true },
  });
  if (!feed) return new Response("Not Found", { status: 404 });

  // 글 상세·댓글 액션과 같은 게이트(lib/feed-access): 비관리자는 게시·미숨김·접근 가능한 글만 구독.
  if (!canReadFeed(feed, role))
    return new Response("Forbidden", { status: 403 });

  // 공개 글은 비로그인도 구독 → IP당 동시 연결 상한(lib/sse).
  return sseResponse(
    req.signal,
    (send) => [subscribeFeed(feedId, (ev) => send(sseEvent(ev)))],
    {
      key: await clientIpKey(),
      pool: "public", // 비로그인 독자도 여는 연결 — 회원 알림(member)과 전체 상한을 따로
      recheck: () => allowed(feedId, role),
      recheckMs: FEED_STREAM_RECHECK_MS,
    },
  );
}
