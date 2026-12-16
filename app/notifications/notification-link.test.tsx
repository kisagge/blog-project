import { afterEach, describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import NotificationLink from "@/app/notifications/notification-link";

const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
vi.stubGlobal("fetch", fetchMock);
afterEach(() => fetchMock.mockClear());

describe("알림 링크", () => {
  test("안읽은 알림을 누르면 그 알림만 읽음 요청(페이지가 넘어가도 끊기지 않게 keepalive)", () => {
    render(
      <NotificationLink id="n1" href="/feed/a" unread>
        새 댓글
      </NotificationLink>,
    );
    const link = screen.getByRole("link", { name: "새 댓글" });
    link.addEventListener("click", (e) => e.preventDefault()); // jsdom 이동 방지
    fireEvent.click(link);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/notifications/read",
      expect.objectContaining({
        method: "POST",
        keepalive: true,
        body: JSON.stringify({ id: "n1" }),
      }),
    );
    expect(link).toHaveAttribute("href", "/feed/a");
  });

  test("이미 읽은 알림은 요청하지 않음", () => {
    render(
      <NotificationLink id="n2" href="/feed/b" unread={false}>
        지난 알림
      </NotificationLink>,
    );
    const link = screen.getByRole("link", { name: "지난 알림" });
    link.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(link);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
