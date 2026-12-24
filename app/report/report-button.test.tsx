import { describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/app/report/report-actions", () => ({ submitReportAction: vi.fn() }));

import ReportButton from "@/app/report/report-button";

describe("신고 창 제목·안내", () => {
  test.each([
    ["comment", "댓글 신고"],
    ["feed", "글 신고"],
    ["user", "프로필 신고"],
  ] as const)("%s → %s(대화상자 이름도)", (targetType, title) => {
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute("open", "");
    };
    render(<ReportButton targetType={targetType} targetId="t1" />);
    fireEvent.click(screen.getByRole("button", { name: "신고" }));
    expect(screen.getByRole("dialog", { name: title })).toBeInTheDocument();
    if (targetType === "user")
      expect(screen.getByRole("dialog")).toHaveTextContent("닉네임·사진·소개");
  });
});
