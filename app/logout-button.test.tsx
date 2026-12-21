// 로그아웃하면 이 브라우저의 푸시 구독도 해제 — 쿠키만 지우면 공용 PC·남의 기기에 알림이 계속 떴다.
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const unsubscribePush = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
const logout = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/app/actions/push", () => ({ unsubscribePush }));
vi.mock("@/app/actions/auth", () => ({ logout }));

import LogoutButton from "@/app/logout-button";

afterEach(() => {
  vi.unstubAllGlobals();
  unsubscribePush.mockClear();
  logout.mockClear();
});

describe("로그아웃 버튼", () => {
  test("이 브라우저에 푸시 구독이 있으면 서버·브라우저 양쪽에서 해제한 뒤 로그아웃", async () => {
    const sub = {
      endpoint: "https://fcm.googleapis.com/fcm/send/me",
      unsubscribe: vi.fn(async () => true),
    };
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        getRegistration: async () => ({
          pushManager: { getSubscription: async () => sub },
        }),
      },
    });
    vi.stubGlobal("PushManager", function PushManager() {});
    render(<LogoutButton />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
    });
    expect(unsubscribePush).toHaveBeenCalledWith(sub.endpoint);
    expect(sub.unsubscribe).toHaveBeenCalled();
    expect(logout).toHaveBeenCalled();
  });

  test("푸시를 쓰지 않는 브라우저도 그냥 로그아웃", async () => {
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: undefined,
    });
    render(<LogoutButton />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
    });
    expect(unsubscribePush).not.toHaveBeenCalled();
    expect(logout).toHaveBeenCalled();
  });
});
