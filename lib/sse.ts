// SSE(Server-Sent Events) 응답 공용. 알림·피드 이벤트 라우트가 같은 스트림 수명주기를 쓴다:
// 연결 주석 → setup이 초기값 전송·구독 → 주기 핑 → 요청 중단/스트림 취소 시 구독 해제·핑 정지·종료.

const HEARTBEAT_MS = 25_000; // nginx idle 타임아웃·프록시 버퍼링 회피용 주기 핑
// 최대 수명: 권한은 연결할 때 검사하므로, 오래 열린 연결은 그 뒤의 변화(차단·로그아웃·세션 무효화)를 모른다.
// 수명이 다하면 닫아 브라우저가 다시 연결하며 처음부터 다시 검사받게 한다(+지터 — 한꺼번에 몰리지 않게).
const MAX_LIFETIME_MS = 10 * 60_000;

// 동시 연결 상한. 요청 수 제한(proxy)은 "열려 있는" 연결 수를 세지 못해, 한 IP가 스트림 수백 개를
// 열어 두면 nginx 연결과 메모리를 다 쓴다. 탭당 최대 2개(알림·글)라 IP당 20이면 정상 사용엔 넉넉.
// 모듈이 라우트 번들마다 따로 평가될 수 있어 lib/events와 같이 globalThis에 둔다.
// 전체 상한은 몫을 나눈다 — 하나를 같이 쓰면 글에 비로그인 독자가 몰릴 때 회원 알림 연결까지 429로 막혔다
// (EventSource는 429 뒤 다시 연결하지 않아 그 탭은 새로 고칠 때까지 알림이 안 옴).
const MAX_PER_KEY = 20;
export type SsePool = "public" | "member";
export const SSE_POOL_MAX: Record<SsePool, number> = {
  public: 400,
  member: 300,
};
const g = globalThis as unknown as {
  __sseConns?: {
    byKey: Map<string, number>;
    byPool: Record<SsePool, number>;
  };
};
const conns = (g.__sseConns ??= {
  byKey: new Map(),
  byPool: { public: 0, member: 0 },
});

// 열린 스트림의 닫기 함수들(프로세스 전역). 종료 신호 때 한꺼번에 닫는다 — closeAllSseStreams.
const open = ((
  globalThis as unknown as { __sseOpen?: Set<() => void> }
).__sseOpen ??= new Set());

// 열린 SSE 스트림을 모두 끝낸다(구독 해제·핑 정지·연결 자리 반납). 닫은 개수.
// next start는 SIGTERM에 server.close()로 열린 연결이 끝나기를 기다리는데, SSE는 스스로 끝나지 않아
// 배포·자동 재시작 때 종료가 막혔다(docker가 10초 뒤 강제 종료 — 그동안 새 요청은 거부돼 nginx 502,
// 진행 중이던 예약 발행·보존 정리도 중간에 끊김). 브라우저는 정상 종료된 스트림에 스스로 다시 연결한다.
export function closeAllSseStreams(): number {
  const closers = [...open];
  closers.forEach((c) => c());
  return closers.length;
}

// 종료 신호(SIGTERM·SIGINT)에 열린 스트림을 닫도록 한 번만 등록(instrumentation에서 호출).
// 프로세스 종료 자체는 next start의 처리에 맡긴다.
export function installSseShutdown(): void {
  const flag = globalThis as unknown as { __sseShutdown?: boolean };
  if (flag.__sseShutdown) return;
  flag.__sseShutdown = true;
  const onSignal = () => {
    const n = closeAllSseStreams();
    if (n) console.log(`[sse] 종료 신호 — 열린 스트림 ${n}개 닫음`);
  };
  process.once("SIGTERM", onSignal);
  process.once("SIGINT", onSignal);
}

// 자리 확보(없으면 null). 반환한 release는 여러 번 불러도 한 번만 반납.
function acquire(
  key: string,
  perKey: number,
  pool: SsePool,
): (() => void) | null {
  const n = conns.byKey.get(key) ?? 0;
  if (n >= perKey || conns.byPool[pool] >= SSE_POOL_MAX[pool]) return null;
  conns.byKey.set(key, n + 1);
  conns.byPool[pool]++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const left = (conns.byKey.get(key) ?? 1) - 1;
    if (left <= 0) conns.byKey.delete(key);
    else conns.byKey.set(key, left);
    conns.byPool[pool]--;
  };
}

// SSE 메시지 1건. 이름 있으면 `event:` 줄 추가, 문자열이 아닌 값은 JSON.
export function sseEvent(data: unknown, event?: string): string {
  const body =
    typeof data === "string" || typeof data === "number"
      ? String(data)
      : JSON.stringify(data);
  return `${event ? `event: ${event}\n` : ""}data: ${body}\n\n`;
}

// setup: 연결 직후 동기로 호출(초기값 전송·구독). 반환한 해제 함수들은 연결 종료 시 호출.
// recheck: 열린 동안 recheckMs마다 권한을 다시 확인(false면 닫음, 오류는 일시적일 수 있어 유지).
// 초기값 조회 같은 비동기 작업은 호출 전에 끝내 둘 것(start를 동기로 유지 → 중단 경합 없음).
// key(보통 클라이언트 IP)를 주면 동시 연결 상한을 적용 — 넘으면 429(EventSource는 재연결을 멈춤).
export function sseResponse(
  signal: AbortSignal,
  setup: (send: (chunk: string) => void) => Array<() => void>,
  {
    heartbeatMs = HEARTBEAT_MS,
    key,
    perKey = MAX_PER_KEY,
    pool = "public",
    recheck,
    recheckMs = 30_000,
    maxLifetimeMs = MAX_LIFETIME_MS,
  }: {
    heartbeatMs?: number;
    key?: string;
    perKey?: number;
    pool?: SsePool; // 전체 상한의 몫(글 실시간 = public, 로그인 알림 = member)
    recheck?: () => Promise<boolean>;
    recheckMs?: number;
    maxLifetimeMs?: number;
  } = {},
): Response {
  const release = key ? acquire(key, perKey, pool) : () => {};
  if (!release)
    return new Response("Too Many Connections", {
      status: 429,
      headers: { "Retry-After": "30" },
    });
  const encoder = new TextEncoder();
  let unsubs: Array<() => void> = [];
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let rechecker: ReturnType<typeof setInterval> | undefined;
  let lifetime: ReturnType<typeof setTimeout> | undefined;
  let closer: (() => void) | undefined;

  function cleanup() {
    if (closer) open.delete(closer);
    unsubs.forEach((u) => u());
    unsubs = [];
    if (heartbeat) clearInterval(heartbeat);
    if (rechecker) clearInterval(rechecker);
    if (lifetime) clearTimeout(lifetime);
    heartbeat = rechecker = lifetime = undefined;
    release!();
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const close = () => {
        try {
          controller.close();
        } catch {
          // 이미 닫힘
        }
      };
      if (signal.aborted) {
        cleanup();
        return close();
      }
      signal.addEventListener("abort", () => {
        cleanup();
        close();
      });
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          // 이미 닫힘 — 무시(정리는 cleanup).
        }
      };
      send(": connected\n\n");
      unsubs = setup(send);
      heartbeat = setInterval(() => send(": ping\n\n"), heartbeatMs);
      closer = () => {
        cleanup();
        close();
      };
      open.add(closer);
      const end = closer;
      if (recheck)
        rechecker = setInterval(() => {
          recheck().then(
            (ok) => {
              if (!ok) end();
            },
            () => {}, // 일시적 오류(DB 바쁨 등)로는 끊지 않는다 — 다음 확인·최대 수명이 처리
          );
        }, recheckMs);
      lifetime = setTimeout(end, maxLifetimeMs * (1 + Math.random() * 0.1));
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      // 스트림이 끝나면 연결도 닫는다. keep-alive면 종료 신호로 스트림을 닫아도 브라우저가 연결을 재사용하려고
      // 붙잡아 두고, 이미 server.close()를 시작한 서버는 그 연결이 끝나기를 계속 기다렸다(실브라우저에서 확인).
      // 장시간 스트림이라 연결 재사용 이득은 없다 — 다시 연결할 땐 새 연결로.
      Connection: "close",
      "X-Accel-Buffering": "no", // nginx 응답 버퍼링 비활성(SSE 즉시 전달)
    },
  });
}
