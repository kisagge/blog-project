// 글 실시간 연결: 연결할 때의 게이트 + 열린 동안의 재확인(공개 범위·숨김·점검 모드).
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const st = vi.hoisted(() => ({
  feed: {
    visibility: "public",
    status: "published",
    hiddenAt: null,
  } as null | {
    visibility: string;
    status: string;
    hiddenAt: Date | null;
  },
  role: "anon",
  publicEnabled: true,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { feed: { findUnique: vi.fn(async () => st.feed) } },
}));
vi.mock("@/lib/dal", () => ({ getViewerRole: vi.fn(async () => st.role) }));
vi.mock("@/lib/site-config", async (orig) => ({
  ...(await orig<typeof import("@/lib/site-config")>()),
  getPublicEnabled: vi.fn(async () => st.publicEnabled),
}));
vi.mock("@/lib/form-guard", () => ({
  clientIpKey: vi.fn(async () => "1.1.1.1"),
}));
const unsub = vi.hoisted(() => vi.fn());
vi.mock("@/lib/events", () => ({ subscribeFeed: vi.fn(() => unsub) }));

import { GET, FEED_STREAM_RECHECK_MS } from "@/app/api/feed-events/route";
import { closeAllSseStreams } from "@/lib/sse";

const req = () => new Request("http://x/api/feed-events?feed=f1");

beforeEach(() => {
  st.feed = { visibility: "public", status: "published", hiddenAt: null };
  st.role = "anon";
  st.publicEnabled = true;
  unsub.mockClear();
});
afterEach(() => {
  closeAllSseStreams();
  vi.useRealTimers();
});

describe("글 실시간 연결", () => {
  test("점검 중이면 비관리자는 503, 관리자는 연결", async () => {
    st.publicEnabled = false;
    expect((await GET(req())).status).toBe(503);
    st.role = "admin";
    expect((await GET(req())).status).toBe(200);
  });

  test("열린 동안 글이 회원 공개로 바뀌면 비회원 연결을 닫는다", async () => {
    vi.useFakeTimers();
    const res = await GET(req());
    expect(res.status).toBe(200);
    await vi.advanceTimersByTimeAsync(FEED_STREAM_RECHECK_MS);
    expect(unsub).not.toHaveBeenCalled();
    st.feed = { visibility: "members", status: "published", hiddenAt: null };
    await vi.advanceTimersByTimeAsync(FEED_STREAM_RECHECK_MS);
    expect(unsub).toHaveBeenCalledTimes(1);
  });

  test("열린 동안 숨겨지거나 지워지거나 점검이 시작되면 닫는다", async () => {
    vi.useFakeTimers();
    st.role = "member";
    for (const change of [
      () =>
        (st.feed = {
          visibility: "public",
          status: "published",
          hiddenAt: new Date(),
        }),
      () => (st.feed = null),
      () => (st.publicEnabled = false),
    ]) {
      st.feed = { visibility: "public", status: "published", hiddenAt: null };
      st.publicEnabled = true;
      unsub.mockClear();
      await GET(req());
      change();
      await vi.advanceTimersByTimeAsync(FEED_STREAM_RECHECK_MS);
      expect(unsub).toHaveBeenCalledTimes(1);
    }
  });
});
