import { describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const { sendTestMailAction } = vi.hoisted(() => ({
  sendTestMailAction: vi.fn(),
}));
vi.mock("@/app/admin/site-actions", () => ({ sendTestMailAction }));

import SmtpTestForm from "@/app/admin/settings/smtp-test-form";

async function submit() {
  await act(async () => {
    fireEvent.submit(screen.getByLabelText("받는 주소").closest("form")!);
  });
}

describe("SmtpTestForm", () => {
  test("이름표·자동완성, 성공 시 상태 메시지(role=status)", async () => {
    sendTestMailAction.mockResolvedValueOnce({ done: true });
    render(<SmtpTestForm />);
    const input = screen.getByLabelText("받는 주소");
    expect(input).toHaveAttribute("type", "email");
    expect(input).toHaveAttribute("autocomplete", "email");
    await submit();
    expect(await screen.findByRole("status")).toHaveTextContent(
      /테스트 메일을 보냈습니다/,
    );
  });

  test("실패는 role=alert, 필드 오류는 입력에 연결", async () => {
    sendTestMailAction.mockResolvedValueOnce({
      errors: { email: ["올바른 이메일을 입력하세요."] },
    });
    render(<SmtpTestForm />);
    await submit();
    const input = screen.getByLabelText("받는 주소");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription(/올바른 이메일/);
  });
});
