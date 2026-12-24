import { beforeEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const resetProfileAction = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/app/admin/reports/actions", () => ({ resetProfileAction }));

import ResetProfileButton from "@/app/admin/reset-profile-button";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});

describe("회원 상세의 프로필 초기화", () => {
  test("신고가 없어도 관리자가 확인 창을 거쳐 초기화(예전엔 신고 큐에서만)", async () => {
    render(<ResetProfileButton id="u1" label="나쁜닉" />);
    fireEvent.click(
      screen.getByRole("button", { name: "‘나쁜닉’ 프로필 초기화" }),
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    });
    expect(resetProfileAction).toHaveBeenCalledWith("u1");
  });
});
