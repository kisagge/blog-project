// 푸시 켜기: 권한이 막혀 있거나 실패하면 아무 반응이 없어 왜 안 되는지 알 수 없었다 → 안내.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const subscribePush = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
vi.mock("@/app/actions/push", () => ({
  subscribePush,
  unsubscribePush: vi.fn(async () => ({ ok: true })),
}));

import PushToggle from "@/app/push-toggle";

const sub = {
  endpoint: "https://fcm.googleapis.com/fcm/send/x",
  toJSON: () => ({
    endpoint: "https://fcm.googleapis.com/fcm/send/x",
    keys: { p256dh: "k", auth: "a" },
  }),
  unsubscribe: vi.fn(async () => true),
};
const pushManager = {
  getSubscription: vi.fn(async () => null as null | typeof sub),
  subscribe: vi.fn(async () => sub),
};
const perm = { value: "granted" as NotificationPermission };

beforeEach(() => {
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { ready: Promise.resolve({ pushManager }) },
  });
  vi.stubGlobal("PushManager", function PushManager() {});
  vi.stubGlobal("Notification", {
    get permission() {
      return perm.value === "denied" ? "denied" : "default";
    },
    requestPermission: vi.fn(async () => perm.value),
  });
  perm.value = "granted";
  subscribePush.mockClear();
  subscribePush.mockResolvedValue({ ok: true });
  pushManager.subscribe.mockClear();
  pushManager.subscribe.mockResolvedValue(sub);
  sub.unsubscribe.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

async function renderToggle() {
  render(<PushToggle vapidKey="BAAA" />);
  return screen.findByRole("button", { name: /알림 받기/ });
}

describe("PushToggle", () => {
  test("켜기 성공 → 눌림 상태", async () => {
    const btn = await renderToggle();
    await act(async () => fireEvent.click(btn));
    expect(screen.getByRole("button", { name: /알림 끄기/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("브라우저에서 알림이 막혀 있으면 허용하는 방법을 안내", async () => {
    perm.value = "denied";
    const btn = await renderToggle();
    await act(async () => fireEvent.click(btn));
    expect(screen.getByRole("alert")).toHaveTextContent(
      /브라우저에서 이 사이트의 알림이 차단/,
    );
    expect(subscribePush).not.toHaveBeenCalled();
  });

  test("서버 저장이 거절되면(한도 등) 안내하고, 브라우저 구독도 되돌려 꺼진 상태 유지", async () => {
    subscribePush.mockResolvedValue({ ok: false });
    const btn = await renderToggle();
    await act(async () => fireEvent.click(btn));
    expect(screen.getByRole("alert")).toHaveTextContent(
      /알림을 켜지 못했습니다/,
    );
    expect(sub.unsubscribe).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /알림 받기/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  test("오류가 나도(푸시 서비스 연결 실패) 안내", async () => {
    pushManager.subscribe.mockRejectedValue(new Error("AbortError"));
    const btn = await renderToggle();
    await act(async () => fireEvent.click(btn));
    expect(screen.getByRole("alert")).toHaveTextContent(
      /알림을 켜지 못했습니다/,
    );
  });
});
