// 브라우저 EventSource는 네트워크 끊김엔 스스로 다시 연결하지만 HTTP 오류(배포 중 502, 연결 상한 429)엔
// 영영 멈춘다 — 배포 뒤 열려 있던 탭의 알림 배지·실시간 댓글이 새로고침 전까지 죽었다.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { FakeEventSource } from "@/test/helpers";
import { resilientEventSource } from "@/app/ui/resilient-event-source";

const last = () => FakeEventSource.instances.at(-1)!;
const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => hidden,
  });
  document.dispatchEvent(new Event("visibilitychange"));
};

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(1); // 지터 고정(최대값)
  setHidden(false);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("resilientEventSource", () => {
  test("브라우저가 포기한 연결(HTTP 오류)은 잠시 뒤 새로 열고, 등록한 리스너를 다시 붙임", () => {
    const s = resilientEventSource("/api/x", {
      minDelayMs: 1000,
      maxDelayMs: 30_000,
    });
    const got: string[] = [];
    s.on("unread", (e) => got.push(e.data));
    const first = last();
    first.open();
    first.emit("unread", "1");
    first.fail(true);
    expect(FakeEventSource.instances).toHaveLength(1);
    vi.advanceTimersByTime(999);
    expect(FakeEventSource.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(first.closed).toBe(true);
    last().emit("unread", "2");
    expect(got).toEqual(["1", "2"]);
    s.close();
  });

  test("네트워크 끊김(브라우저가 스스로 재연결 중)엔 새로 열지 않음", () => {
    const s = resilientEventSource("/api/x");
    last().open();
    last().fail(false);
    vi.advanceTimersByTime(60_000);
    expect(FakeEventSource.instances).toHaveLength(1);
    s.close();
  });

  test("계속 실패하면 간격을 늘리고(상한까지), 연결되면 처음 간격으로", () => {
    const s = resilientEventSource("/api/x", {
      minDelayMs: 1000,
      maxDelayMs: 4000,
    });
    const waits: number[] = [];
    for (let i = 0; i < 4; i++) {
      const n = FakeEventSource.instances.length;
      last().fail(true);
      let t = 0;
      while (FakeEventSource.instances.length === n) {
        vi.advanceTimersByTime(100);
        t += 100;
      }
      waits.push(t);
    }
    expect(waits).toEqual([1000, 2000, 4000, 4000]);
    last().open(); // 성공 → 간격 초기화
    last().fail(true);
    vi.advanceTimersByTime(1000);
    expect(FakeEventSource.instances).toHaveLength(6);
    s.close();
  });

  test("다시 연결되면 onOpen(true) — 끊긴 동안의 유실을 메우게, 첫 연결은 false", () => {
    const s = resilientEventSource("/api/x", { minDelayMs: 10 });
    const opens: boolean[] = [];
    s.onOpen((re) => opens.push(re));
    last().open();
    last().fail(true);
    vi.advanceTimersByTime(10);
    last().open();
    expect(opens).toEqual([false, true]);
    s.close();
  });

  test("탭이 숨으면 닫고(서버 연결 자리를 차지하지 않게), 다시 보이면 바로 열어 재동기화", () => {
    const s = resilientEventSource("/api/x");
    const opens: boolean[] = [];
    s.onOpen((re) => opens.push(re));
    last().open();
    setHidden(true);
    expect(last().closed).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(FakeEventSource.instances).toHaveLength(1); // 숨은 동안 재연결 안 함
    setHidden(false);
    expect(FakeEventSource.instances).toHaveLength(2);
    last().open();
    expect(opens).toEqual([false, true]);
    s.close();
  });

  test("close() 뒤엔 실패·탭 전환에도 다시 열지 않음", () => {
    const s = resilientEventSource("/api/x", { minDelayMs: 10 });
    const es = last();
    es.fail(true);
    s.close();
    vi.advanceTimersByTime(1000);
    setHidden(true);
    setHidden(false);
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  test("숨은 탭에서 처음 열면 보일 때까지 연결하지 않음", () => {
    setHidden(true);
    const s = resilientEventSource("/api/x");
    expect(FakeEventSource.instances).toHaveLength(0);
    setHidden(false);
    expect(FakeEventSource.instances).toHaveLength(1);
    s.close();
  });
});
