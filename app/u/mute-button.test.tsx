import { describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const { muteAction, unmuteAction } = vi.hoisted(() => ({
  muteAction: vi.fn(async () => ({ muted: true })),
  unmuteAction: vi.fn(async () => ({ muted: false })),
}));
vi.mock("@/app/u/mute-actions", () => ({ muteAction, unmuteAction }));

import MuteButton from "@/app/u/mute-button";

describe("MuteButton", () => {
  test("이름이 상태를 말하는 버튼(숨기기 ↔ 숨김 해제 — 눌림 상태를 따로 두면 '숨김 해제, 눌림'처럼 모순) + 설명 연결, 누르면 숨김 → 상태 안내", async () => {
    render(<MuteButton targetId="t1" nickname="철수" initialMuted={false} />);
    const btn = screen.getByRole("button", { name: "숨기기" });
    expect(btn).not.toHaveAttribute("aria-pressed");
    expect(btn).toHaveAccessibleDescription(/댓글·글·알림/);
    await act(async () => {
      fireEvent.click(btn);
    });
    expect(muteAction).toHaveBeenCalledWith("t1");
    expect(
      screen.getByRole("button", { name: "숨김 해제" }),
    ).not.toHaveAttribute("aria-pressed");
    expect(screen.getByRole("status")).toHaveTextContent("철수님을 숨겼습니다");
  });

  test("실패하면 되돌리고 오류(role=alert)", async () => {
    muteAction.mockResolvedValueOnce({
      error: "자기 자신은 숨길 수 없습니다.",
    } as never);
    render(<MuteButton targetId="t1" nickname="철수" initialMuted={false} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "숨기기" }));
    });
    expect(screen.getByRole("button", { name: "숨기기" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("자기 자신은");
  });
});
