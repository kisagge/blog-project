import { describe, expect, test, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

vi.mock("@/lib/dal", () => ({ verifySession: vi.fn() }));
vi.mock("./report-actions-buttons", () => ({ default: () => null }));
const base = {
  targetType: "comment" as const,
  slug: "post",
  authorNickname: "작성자",
  authorId: "u1",
  reportCount: 2,
  reasons: ["abuse" as const],
  firstReportedAt: "2026-12-10T00:00:00.000Z",
  hidden: false,
};
vi.mock("@/lib/reports", () => ({
  countHiddenTargets: vi.fn(async () => 0),
  listReportQueue: vi.fn(async () => [
    {
      ...base,
      targetId: "c1",
      preview: "착한 말",
      reportedText: "나쁜 말",
      editedSinceReport: true,
      details: [],
    },
    {
      ...base,
      targetId: "c2",
      preview: "그대로",
      reportedText: "그대로",
      editedSinceReport: false,
      details: [],
    },
  ]),
}));

import AdminReportsPage from "@/app/admin/reports/page";

describe("관리자 신고 큐 — 신고 뒤 수정", () => {
  test("고친 대상엔 '신고 후 수정됨'과 신고 당시 내용, 그대로인 대상엔 표시 없음", async () => {
    render(await AdminReportsPage());
    const items = screen.getAllByRole("listitem");
    const edited = items.find((li) => li.textContent?.includes("착한 말"))!;
    expect(within(edited).getByText("신고 후 수정됨")).toBeInTheDocument();
    const original = within(edited).getByRole("group", {
      name: "신고 당시 내용",
    });
    expect(original).toHaveTextContent("나쁜 말");
    const same = items.find((li) => li.textContent?.includes("그대로"))!;
    expect(within(same).queryByText("신고 후 수정됨")).toBeNull();
    expect(
      within(same).queryByRole("group", { name: "신고 당시 내용" }),
    ).toBeNull();
  });
});
