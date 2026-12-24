import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/app/admin/reports/actions", () => ({
  hideTargetAction: vi.fn(),
  unhideTargetAction: vi.fn(),
  dismissReportsAction: vi.fn(),
  resetProfileAction: vi.fn(),
}));

import ReportActionButtons from "@/app/admin/reports/report-actions-buttons";

describe("신고 처리 버튼 이름", () => {
  test("목록에서 반복되는 버튼을 대상별로 구별(‘미리보기’ 숨김·기각·프로필 초기화·숨김 해제)", () => {
    const { unmount } = render(
      <ReportActionButtons
        targetType="comment"
        targetId="c1"
        kind="pending"
        label="문제 댓글"
      />,
    );
    expect(
      screen.getByRole("button", { name: "‘문제 댓글’ 숨김" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "‘문제 댓글’ 신고 기각" }),
    ).toBeInTheDocument();
    unmount();
    const u2 = render(
      <ReportActionButtons
        targetType="user"
        targetId="u1"
        kind="pending"
        label="닉"
      />,
    );
    expect(
      screen.getByRole("button", { name: "‘닉’ 프로필 초기화" }),
    ).toBeInTheDocument();
    u2.unmount();
    render(
      <ReportActionButtons
        targetType="feed"
        targetId="f1"
        kind="hidden"
        label="가린 글"
      />,
    );
    expect(
      screen.getByRole("button", { name: "‘가린 글’ 숨김 해제" }),
    ).toBeInTheDocument();
  });
});
