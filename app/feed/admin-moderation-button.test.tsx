import { beforeEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

const { hideTargetAction, unhideTargetAction } = vi.hoisted(() => ({
  hideTargetAction: vi.fn(async () => {}),
  unhideTargetAction: vi.fn(async () => {}),
}));
vi.mock("@/app/admin/reports/actions", () => ({
  hideTargetAction,
  unhideTargetAction,
}));

import AdminModerationButton from "@/app/feed/admin-moderation-button";

// jsdom은 <dialog>.showModal/close를 구현하지 않음 → open 속성 토글로 대체
beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});

async function confirmIn(dialogName: string, confirmLabel: string) {
  const dialog = screen.getByRole("dialog", { name: dialogName });
  await act(async () => {
    fireEvent.click(within(dialog).getByRole("button", { name: confirmLabel }));
  });
}

describe("AdminModerationButton", () => {
  test("글(기본): 숨김 확인 → hideTargetAction('feed', id)", async () => {
    render(<AdminModerationButton targetId="f1" hidden={false} />);
    fireEvent.click(screen.getByRole("button", { name: "숨김" }));
    await confirmIn("이 글을 숨길까요?", "숨김");
    expect(hideTargetAction).toHaveBeenCalledWith("feed", "f1");
  });

  test("댓글: 문구가 댓글 기준, 숨김 해제 → unhideTargetAction('comment', id)", async () => {
    render(<AdminModerationButton targetType="comment" targetId="c1" hidden />);
    fireEvent.click(screen.getByRole("button", { name: "숨김 해제" }));
    await confirmIn("댓글 숨김을 해제할까요?", "숨김 해제");
    expect(unhideTargetAction).toHaveBeenCalledWith("comment", "c1");
  });

  test("목록용 이름(label): 여러 버튼을 대상별로 구별", () => {
    render(
      <AdminModerationButton
        targetType="comment"
        targetId="c2"
        hidden={false}
        label="첫 댓글"
      />,
    );
    expect(
      screen.getByRole("button", { name: "댓글 숨김: 첫 댓글" }),
    ).toBeInTheDocument();
  });
});
