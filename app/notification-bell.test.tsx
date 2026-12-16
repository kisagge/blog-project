import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { mockUsePathname } = vi.hoisted(() => ({
  mockUsePathname: vi.fn(() => "/"),
}));
vi.mock("next/navigation", () => ({ usePathname: mockUsePathname }));

import NotificationBell from "@/app/notification-bell";
import { FakeEventSource } from "@/test/helpers";

// jsdom엔 EventSource가 없어 no-op 가짜 주입(벨은 addEventListener("unread")만 사용).

describe("NotificationBell(헤더 종)", () => {
  const orig = globalThis.EventSource;
  beforeEach(() => {
    // @ts-expect-error 테스트용 주입
    globalThis.EventSource = FakeEventSource;
    mockUsePathname.mockReturnValue("/");
  });
  afterEach(() => {
    globalThis.EventSource = orig;
  });

  test("회원 + /notifications → 종 유지(이제 알림 화면에 들어가도 전부 읽음이 되지 않아 배지 수가 의미 있음)", () => {
    mockUsePathname.mockReturnValue("/notifications");
    render(<NotificationBell initialUnread={2} />);
    expect(screen.queryByRole("link", { name: "알림 설정" })).toBeNull();
    expect(
      screen.getByRole("link", { name: "알림 2개 안읽음" }),
    ).toHaveAttribute("href", "/notifications");
  });

  test("회원 + 다른 경로 → 종(알림 링크)", () => {
    mockUsePathname.mockReturnValue("/");
    render(<NotificationBell initialUnread={3} />);
    expect(screen.queryByRole("link", { name: "알림 설정" })).toBeNull();
    expect(screen.getByRole("link", { name: /알림/ })).toHaveAttribute(
      "href",
      "/notifications",
    );
  });

  test("관리자 + /notifications → 종(톱니바퀴 미노출)", () => {
    mockUsePathname.mockReturnValue("/notifications");
    render(<NotificationBell initialUnread={0} />);
    expect(screen.queryByRole("link", { name: "알림 설정" })).toBeNull();
    expect(screen.getByRole("link", { name: /알림/ })).toHaveAttribute(
      "href",
      "/notifications",
    );
  });
});
