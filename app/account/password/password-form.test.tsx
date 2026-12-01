import { describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const { changePasswordAction } = vi.hoisted(() => ({
  changePasswordAction: vi.fn(),
}));
vi.mock("@/app/account/password/actions", () => ({ changePasswordAction }));

import PasswordForm from "@/app/account/password/password-form";

async function submit() {
  await act(async () => {
    fireEvent.submit(screen.getByLabelText("현재 비밀번호").closest("form")!);
  });
}

describe("PasswordForm", () => {
  test("입력마다 이름표·자동완성, 비밀번호 관리자용 아이디 칸", () => {
    render(<PasswordForm email="me@x.com" />);
    expect(screen.getByLabelText("현재 비밀번호")).toHaveAttribute(
      "autocomplete",
      "current-password",
    );
    expect(screen.getByLabelText("새 비밀번호")).toHaveAttribute(
      "autocomplete",
      "new-password",
    );
    expect(screen.getByLabelText("새 비밀번호 확인")).toHaveAttribute(
      "autocomplete",
      "new-password",
    );
    expect(screen.getByLabelText("새 비밀번호")).toHaveAccessibleDescription(
      /8자 이상/,
    );
    const user = document.querySelector('input[autocomplete="username"]');
    expect(user).toHaveValue("me@x.com");
  });

  test("필드 오류는 해당 입력에 연결", async () => {
    changePasswordAction.mockResolvedValueOnce({
      errors: { current: ["현재 비밀번호가 올바르지 않습니다."] },
    });
    render(<PasswordForm email="me@x.com" />);
    await submit();
    const cur = screen.getByLabelText("현재 비밀번호");
    expect(cur).toHaveAttribute("aria-invalid", "true");
    expect(cur).toHaveAccessibleDescription(
      /현재 비밀번호가 올바르지 않습니다/,
    );
  });

  test("성공하면 상태 메시지(role=status)", async () => {
    changePasswordAction.mockResolvedValueOnce({ done: true });
    render(<PasswordForm email="me@x.com" />);
    await submit();
    expect(await screen.findByRole("status")).toHaveTextContent(
      /비밀번호를 변경했습니다/,
    );
  });
});
