import { afterEach, describe, expect, test, vi } from "vitest";
import {
  closeAllSseStreams,
  installSseShutdown,
  SSE_POOL_MAX,
  sseEvent,
  sseResponse,
} from "@/lib/sse";

const decoder = new TextDecoder();

// 스트림에서 n개 청크를 읽어 문자열로.
async function readChunks(res: Response, n: number): Promise<string[]> {
  const reader = res.body!.getReader();
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const { value, done } = await reader.read();
    if (done) break;
    out.push(decoder.decode(value));
  }
  reader.releaseLock();
  return out;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("sseEvent", () => {
  test("이름 있는 이벤트와 data 전용 메시지 형식", () => {
    expect(sseEvent(3, "unread")).toBe("event: unread\ndata: 3\n\n");
    expect(sseEvent({ a: 1 })).toBe('data: {"a":1}\n\n');
  });
});

describe("sseResponse", () => {
  test("SSE 헤더 + 연결 주석 + setup이 보낸 메시지", async () => {
    const ac = new AbortController();
    const res = sseResponse(ac.signal, (send) => {
      send(sseEvent(1, "unread"));
      return [];
    });
    expect(res.headers.get("Content-Type")).toBe("text/event-stream");
    // 스트림이 끝나면 연결도 닫음 — keep-alive면 종료 신호로 스트림을 닫아도 브라우저가 연결을 붙잡아 종료가 막힘
    expect(res.headers.get("Connection")).toBe("close");
    expect(res.headers.get("Cache-Control")).toBe("no-cache, no-transform");
    expect(res.headers.get("X-Accel-Buffering")).toBe("no");
    expect(await readChunks(res, 2)).toEqual([
      ": connected\n\n",
      "event: unread\ndata: 1\n\n",
    ]);
    ac.abort();
  });

  test("요청 중단 시 구독 해제 + 하트비트 정지 + 스트림 종료", async () => {
    vi.useFakeTimers();
    const ac = new AbortController();
    const unsub = vi.fn();
    const res = sseResponse(ac.signal, () => [unsub], { heartbeatMs: 1000 });
    const reader = res.body!.getReader();
    await reader.read(); // connected
    vi.advanceTimersByTime(1000);
    expect(decoder.decode((await reader.read()).value)).toBe(": ping\n\n");
    ac.abort();
    expect(unsub).toHaveBeenCalledTimes(1);
    expect((await reader.read()).done).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("이미 중단된 요청이면 setup을 부르지 않고 바로 종료", async () => {
    const ac = new AbortController();
    ac.abort();
    const setup = vi.fn(() => []);
    const res = sseResponse(ac.signal, setup);
    expect(setup).not.toHaveBeenCalled();
    expect((await res.body!.getReader().read()).done).toBe(true);
  });

  test("클라이언트가 스트림을 취소해도 구독 해제", async () => {
    const ac = new AbortController();
    const unsub = vi.fn();
    const res = sseResponse(ac.signal, () => [unsub]);
    await res.body!.cancel();
    expect(unsub).toHaveBeenCalledTimes(1);
  });
});

describe("sseResponse 동시 연결 상한", () => {
  test("같은 키(IP)는 perKey개까지, 넘으면 429 — 연결이 끝나면 자리 반납", async () => {
    const acs = [new AbortController(), new AbortController()];
    const ok = acs.map((ac) =>
      sseResponse(ac.signal, () => [], { key: "1.1.1.1", perKey: 2 }),
    );
    expect(ok.map((r) => r.status)).toEqual([200, 200]);
    const over = sseResponse(new AbortController().signal, () => [], {
      key: "1.1.1.1",
      perKey: 2,
    });
    expect(over.status).toBe(429);
    expect(over.headers.get("Retry-After")).toBeTruthy();
    // 다른 IP는 영향 없음
    const other = new AbortController();
    expect(
      sseResponse(other.signal, () => [], { key: "2.2.2.2", perKey: 2 }).status,
    ).toBe(200);
    acs[0].abort(); // 한 연결 종료 → 자리 반납
    acs[0].abort(); // 중복 종료 신호에도 한 번만 반납
    const again = new AbortController();
    expect(
      sseResponse(again.signal, () => [], { key: "1.1.1.1", perKey: 2 }).status,
    ).toBe(200);
    expect(
      sseResponse(new AbortController().signal, () => [], {
        key: "1.1.1.1",
        perKey: 2,
      }).status,
    ).toBe(429);
    for (const ac of [acs[1], other, again]) ac.abort();
  });

  test("글 실시간(공개)과 알림(회원)은 전체 상한을 따로 — 독자가 몰려도 회원 알림 연결은 열림", () => {
    const acs: AbortController[] = [];
    const open = (pool: "public" | "member", i: number) => {
      const ac = new AbortController();
      acs.push(ac);
      return sseResponse(ac.signal, () => [], { key: `p${pool}-${i}`, pool })
        .status;
    };
    for (let i = 0; i < SSE_POOL_MAX.public; i++)
      expect(open("public", i)).toBe(200);
    expect(open("public", -1)).toBe(429); // 공개 몫 다 참
    expect(open("member", 0)).toBe(200); // 회원 알림은 따로
    acs.forEach((ac) => ac.abort());
    expect(open("public", -2)).toBe(200); // 닫히면 다시 자리
    acs.forEach((ac) => ac.abort());
  });
});

describe("종료 시 열린 스트림 닫기", () => {
  // next start는 SIGTERM에 server.close()로 열린 연결이 끝나기를 기다리는데, SSE는 스스로 끝나지 않아
  // 종료가 막혔다(docker가 10초 뒤 강제 종료 — 그동안 새 요청은 거부돼 nginx 502).
  test("closeAllSseStreams: 열린 스트림을 모두 끝내고 구독·핑·연결 자리를 정리", async () => {
    vi.useFakeTimers();
    const unsub = vi.fn();
    const acs = [new AbortController(), new AbortController()];
    const res = acs.map((ac) =>
      sseResponse(ac.signal, () => [unsub], { key: "9.9.9.9", perKey: 2 }),
    );
    expect(closeAllSseStreams()).toBe(2);
    expect(unsub).toHaveBeenCalledTimes(2);
    for (const r of res) {
      const reader = r.body!.getReader();
      let done = false;
      while (!done) done = (await reader.read()).done;
      expect(done).toBe(true);
    }
    // 자리 반납 — 같은 키로 다시 2개 열 수 있음
    const again = [new AbortController(), new AbortController()].map((ac) =>
      sseResponse(ac.signal, () => [], { key: "9.9.9.9", perKey: 2 }),
    );
    expect(again.map((r) => r.status)).toEqual([200, 200]);
    expect(closeAllSseStreams()).toBe(2);
    expect(closeAllSseStreams()).toBe(0); // 이미 닫힌 스트림은 다시 세지 않음
  });

  test("installSseShutdown: SIGTERM·SIGINT에 한 번만 등록, 신호가 오면 열린 스트림을 닫음", () => {
    const before = process.listeners("SIGTERM").length;
    installSseShutdown();
    installSseShutdown(); // 중복 호출(모듈 재평가)에도 한 번
    const added = process.listeners("SIGTERM").slice(before);
    expect(added).toHaveLength(1);
    expect(process.listeners("SIGINT")).toContain(added[0]);
    const ac = new AbortController();
    const unsub = vi.fn();
    sseResponse(ac.signal, () => [unsub]);
    (added[0] as () => void)();
    expect(unsub).toHaveBeenCalledOnce();
  });
});

describe("열린 연결의 권한 재확인·최대 수명", () => {
  test("주기적 재확인이 실패하면 스트림을 닫고 구독을 해제(연결 뒤 비공개·숨김·차단 반영)", async () => {
    vi.useFakeTimers();
    let ok = true;
    const unsub = vi.fn();
    const res = sseResponse(new AbortController().signal, () => [unsub], {
      heartbeatMs: 60_000,
      recheck: async () => ok,
      recheckMs: 1000,
    });
    const reader = res.body!.getReader();
    await reader.read(); // connected
    await vi.advanceTimersByTimeAsync(1000);
    expect(unsub).not.toHaveBeenCalled(); // 통과하면 유지
    ok = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(unsub).toHaveBeenCalledTimes(1);
    expect((await reader.read()).done).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("재확인 중 오류(일시적 DB 오류)는 끊지 않음", async () => {
    vi.useFakeTimers();
    const unsub = vi.fn();
    sseResponse(new AbortController().signal, () => [unsub], {
      heartbeatMs: 60_000,
      recheck: async () => {
        throw new Error("SQLITE_BUSY");
      },
      recheckMs: 1000,
    });
    await vi.advanceTimersByTimeAsync(3000);
    expect(unsub).not.toHaveBeenCalled();
    closeAllSseStreams();
  });

  test("최대 수명이 지나면 닫는다 — 브라우저가 다시 연결하며 로그인 상태를 처음부터 다시 검사받게", async () => {
    vi.useFakeTimers();
    const unsub = vi.fn();
    const res = sseResponse(new AbortController().signal, () => [unsub], {
      heartbeatMs: 60_000,
      maxLifetimeMs: 5000,
    });
    const reader = res.body!.getReader();
    await reader.read();
    await vi.advanceTimersByTimeAsync(4000);
    expect(unsub).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000); // 지터(최대 +10%) 포함
    expect(unsub).toHaveBeenCalledTimes(1);
    expect((await reader.read()).done).toBe(true);
  });
});
