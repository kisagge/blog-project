import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const st = vi.hoisted(() => ({
  unreadCount: 1,
  member: true,
}));
const list = vi.hoisted(() =>
  vi.fn(async () => ({
    items: [
      {
        id: "n1",
        body: "새 댓글",
        url: "/feed/a",
        readAt: null,
        createdAt: new Date("2026-12-16T01:00:00Z"),
      },
      {
        id: "n2",
        body: "지난 알림",
        url: null,
        readAt: new Date(),
        createdAt: new Date("2026-12-15T01:00:00Z"),
      },
    ],
    total: 2,
    pageSize: 30,
  })),
);
vi.mock("@/lib/notifications", () => ({
  notificationRecipientId: vi.fn(async () => "u1"),
  listNotificationsPage: list,
  countUnread: vi.fn(async () => st.unreadCount),
}));
vi.mock("@/lib/dal", () => ({
  getSession: vi.fn(async () =>
    st.member ? { role: "member" } : { role: "admin" },
  ),
}));
vi.mock("@/app/actions/notifications", () => ({
  markNotificationsReadAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  usePathname: () => "/notifications",
  useSearchParams: () => new URLSearchParams(),
}));

import NotificationsPage from "@/app/notifications/page";

const props = (sp: Record<string, string> = {}) => ({
  searchParams: Promise.resolve(sp),
});

describe("알림 화면", () => {
  test("들어가기만 해서는 읽음 처리하지 않고(누른 것만), 모두 읽음 버튼과 전체·안읽음 보기", async () => {
    render(await NotificationsPage(props()));
    expect(
      screen.getByRole("button", { name: "모두 읽음" }),
    ).toBeInTheDocument();
    const views = screen.getByRole("navigation", { name: "알림 보기" });
    expect(views).toContainElement(screen.getByRole("link", { name: "전체" }));
    expect(screen.getByRole("link", { name: "전체" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: /^안읽음 \d+$/ })).toHaveAttribute(
      "href",
      "/notifications?filter=unread",
    );
    expect(screen.getByRole("link", { name: /새 댓글/ })).toHaveAttribute(
      "href",
      "/feed/a",
    );
    // 회원은 알림 설정으로
    expect(screen.getByRole("link", { name: "알림 설정" })).toHaveAttribute(
      "href",
      "/account/notifications",
    );
  });

  test("안읽음 보기: 안읽은 것만 조회, 안읽은 알림이 없으면 모두 읽음 버튼 없음", async () => {
    st.unreadCount = 0;
    render(await NotificationsPage(props({ filter: "unread" })));
    expect(list).toHaveBeenLastCalledWith("u1", 1, { unreadOnly: true });
    expect(screen.queryByRole("button", { name: "모두 읽음" })).toBeNull();
    expect(screen.getByRole("link", { name: /^안읽음 \d+$/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    st.unreadCount = 1;
  });
});
