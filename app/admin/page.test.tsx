import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/dal", () => ({ verifySession: vi.fn() }));
vi.mock("@/lib/feeds", () => ({
  countFeeds: vi.fn(async () => ({
    total: 3,
    public: 1,
    members: 1,
    private: 1,
  })),
}));
vi.mock("@/lib/site-config", () => ({
  getPublicEnabled: vi.fn(async () => true),
}));
vi.mock("@/lib/users", () => ({ countUsersByStatus: vi.fn(async () => 2) }));
vi.mock("@/lib/df-characters", () => ({ listFeatured: vi.fn(async () => []) }));
vi.mock("@/lib/views", () => ({ countTodayVisitors: vi.fn(async () => 7) }));
vi.mock("@/lib/reports", () => ({
  countPendingReportTargets: vi.fn(async () => 4),
}));

import AdminDashboardPage from "@/app/admin/page";

describe("관리자 대시보드", () => {
  test("미처리 신고 카드(신고 화면으로, 있으면 강조), 오늘 방문자는 통계로", async () => {
    render(await AdminDashboardPage());
    const reports = screen.getByRole("link", { name: /미처리 신고/ });
    expect(reports).toHaveAttribute("href", "/admin/reports");
    expect(reports).toHaveTextContent("4");
    expect(reports.className).toContain("border-red-300");
    expect(screen.getByRole("link", { name: /오늘 방문자/ })).toHaveAttribute(
      "href",
      "/admin/stats",
    );
  });
});
