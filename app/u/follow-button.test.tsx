import { describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/app/u/follow-actions", () => ({
  followAction: vi.fn(async () => ({ following: true })),
  unfollowAction: vi.fn(async () => ({ following: false })),
}));

import FollowButton from "@/app/u/follow-button";
import { followAction } from "@/app/u/follow-actions";

describe("팔로우 실패 안내", () => {
  test("실패하면 되돌리고 이유를 알림(role=alert) — 예전엔 말없이 되돌아가 왜 안 되는지 알 수 없었다", async () => {
    vi.mocked(followAction).mockResolvedValueOnce({
      error: "팔로우할 수 없는 대상입니다.",
    });
    render(<FollowButton targetId="t1" initialFollowing={false} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "팔로우" }));
    });
    expect(screen.getByRole("button", { name: "팔로우" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "팔로우할 수 없는 대상입니다.",
    );
  });
});
