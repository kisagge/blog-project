// 끊겨도 다시 붙는 SSE 연결. 브라우저 EventSource는 네트워크 끊김엔 스스로 다시 연결하지만, HTTP 오류
// (배포·자동 재시작 중 nginx 502, 동시 연결 상한 429)를 받으면 재연결을 영영 포기한다 — 배포 뒤 열려 있던
// 탭의 알림 배지·실시간 댓글이 새로고침 전까지 멈췄다. 그래서:
// - 브라우저가 포기한 연결(readyState CLOSED)은 점점 늘어나는 간격(+지터 — 배포 직후 모든 탭이 한꺼번에
//   몰리지 않게)으로 새로 연다. 연결되면 간격을 처음으로.
// - 탭이 숨으면 닫고 다시 보이면 바로 연다 — 안 보는 탭이 서버의 동시 연결 자리를 차지하지 않게.
// - 다시 연결될 때 onOpen(true)로 알려 끊긴 동안의 유실을 메우게 한다.
// 리스너는 래퍼에 등록해 두고 연결을 새로 열 때마다 다시 붙인다.

type Handler = (e: MessageEvent) => void;

export type ResilientStream = {
  // 이름 있는 이벤트(event: name). 이름 없는 메시지는 "message".
  on(name: string, fn: Handler): () => void;
  onOpen(fn: (reconnected: boolean) => void): () => void;
  close(): void;
};

export function resilientEventSource(
  url: string,
  { minDelayMs = 1000, maxDelayMs = 30_000 } = {},
): ResilientStream {
  const handlers = new Map<string, Set<Handler>>();
  const openFns = new Set<(reconnected: boolean) => void>();
  let es: EventSource | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let attempts = 0;
  let everOpened = false;
  let closed = false;

  // 연결마다 이름별로 한 번만 붙이는 전달자(등록된 핸들러 집합을 그때그때 읽는다)
  const dispatchers = new Map<string, Handler>();
  const dispatcher = (name: string) => {
    let d = dispatchers.get(name);
    if (!d) {
      d = (e) => handlers.get(name)?.forEach((fn) => fn(e));
      dispatchers.set(name, d);
    }
    return d;
  };

  function connect() {
    if (closed || es) return;
    const cur = new EventSource(url);
    es = cur;
    for (const name of handlers.keys())
      cur.addEventListener(name, dispatcher(name));
    cur.onopen = () => {
      attempts = 0;
      const reconnected = everOpened;
      everOpened = true;
      openFns.forEach((fn) => fn(reconnected));
    };
    cur.onerror = () => {
      // CONNECTING이면 브라우저가 스스로 다시 연결하는 중 — 맡겨 둔다.
      if (cur.readyState !== EventSource.CLOSED) return;
      disconnect();
      const delay = Math.min(maxDelayMs, minDelayMs * 2 ** attempts);
      attempts++;
      // 지터: 간격의 50~100% — 배포 직후 열려 있던 탭들이 같은 순간에 몰리지 않게
      timer = setTimeout(
        () => {
          timer = undefined;
          if (!document.hidden) connect();
        },
        Math.round(delay * (0.5 + Math.random() / 2)),
      );
    };
  }

  function disconnect() {
    es?.close();
    es = null;
  }

  function onVisibility() {
    if (document.hidden) {
      if (timer) clearTimeout(timer);
      timer = undefined;
      disconnect();
    } else {
      attempts = 0;
      connect();
    }
  }

  document.addEventListener("visibilitychange", onVisibility);
  if (!document.hidden) connect();

  return {
    on(name, fn) {
      let set = handlers.get(name);
      if (!set) {
        handlers.set(name, (set = new Set()));
        es?.addEventListener(name, dispatcher(name));
      }
      set.add(fn);
      return () => set.delete(fn);
    },
    onOpen(fn) {
      openFns.add(fn);
      return () => openFns.delete(fn);
    },
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      disconnect();
    },
  };
}
