import { describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const { verifySignupCodeAction } = vi.hoisted(() => ({
  verifySignupCodeAction: vi.fn(),
}));
vi.mock("@/app/signup/actions", () => ({
  verifySignupCodeAction,
  resendSignupCode: vi.fn(),
}));

import SignupVerifyForm from "@/app/signup/verify/verify-form";

const future = new Date(Date.now() + 5 * 60_000).toISOString();
async function submit() {
  await act(async () => {
    fireEvent.submit(screen.getByLabelText("인증 코드").closest("form")!);
  });
}

describe("SignupVerifyForm", () => {
  test("코드 입력은 이름표·숫자 키패드·자동완성(one-time-code), 남은 시간 표시", () => {
    render(<SignupVerifyForm expiresAt={future} />);
    const input = screen.getByLabelText("인증 코드");
    expect(input).toHaveAttribute("inputmode", "numeric");
    expect(input).toHaveAttribute("autocomplete", "one-time-code");
    expect(screen.getByText(/^0[45]:\d\d$/)).toBeInTheDocument();
  });

  test("오류는 role=alert로 입력에 연결", async () => {
    verifySignupCodeAction.mockResolvedValueOnce({
      error: "코드가 일치하지 않습니다.",
    });
    render(<SignupVerifyForm expiresAt={future} />);
    await submit();
    const input = screen.getByLabelText("인증 코드");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("코드가 일치하지 않습니다.");
  });

  test("인증 완료 → 승인 안내(role=status)만 남김", async () => {
    verifySignupCodeAction.mockResolvedValueOnce({ done: true });
    render(<SignupVerifyForm expiresAt={future} />);
    await submit();
    expect(screen.getByRole("status")).toHaveTextContent(/관리자가 승인하면/);
    expect(screen.queryByLabelText("인증 코드")).toBeNull();
  });

  test("만료되면 확인 버튼 비활성·만료 표시", () => {
    render(
      <SignupVerifyForm
        expiresAt={new Date(Date.now() - 1000).toISOString()}
      />,
    );
    expect(screen.getByText("만료됨")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "확인" })).toBeDisabled();
  });
});
