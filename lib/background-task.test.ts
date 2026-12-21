// 앱 내부 주기 작업의 상태: 마지막 성공 시각을 남겨, 오래 성공하지 못한 작업을 헬스 체크로 알린다.
// 예전엔 실패가 로그 한 줄로만 남아(컨테이너 로그는 회전) 보존 정리가 며칠씩 멈춰도 알 수 없었다.
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  staleBackgroundTasks,
  startBackgroundTask,
  stopBackgroundTask,
} from "@/lib/background-task";

afterEach(() => {
  stopBackgroundTask("t-ok");
  stopBackgroundTask("t-fail");
  vi.useRealTimers();
});

describe("주기 작업 상태", () => {
  test("계속 실패하면 기준 시간이 지난 뒤 stale, 한 번 성공하면 다시 정상", async () => {
    vi.useFakeTimers();
    let fail = true;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    startBackgroundTask(
      "t-fail",
      async () => {
        if (fail) throw new Error("db down");
      },
      { firstDelayMs: 0, intervalMs: 60_000 },
    );
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await staleBackgroundTasks()).toEqual([]); // 아직 기준(최소 10분) 전
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(await staleBackgroundTasks()).toEqual(["t-fail"]);
    fail = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await staleBackgroundTasks()).toEqual([]);
    err.mockRestore();
  });

  test("잘 도는 작업은 stale이 아님(첫 실행 전 대기 시간도 감안)", async () => {
    vi.useFakeTimers();
    startBackgroundTask("t-ok", async () => {}, {
      firstDelayMs: 10 * 60_000,
      intervalMs: 24 * 60 * 60_000,
    });
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(await staleBackgroundTasks()).toEqual([]);
    await vi.advanceTimersByTimeAsync(3 * 24 * 60 * 60_000);
    expect(await staleBackgroundTasks()).toEqual([]);
  });
});
