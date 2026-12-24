import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("react-dom", async (orig) => ({
  ...(await orig<typeof import("react-dom")>()),
  useFormStatus: vi.fn(() => ({ pending: true })),
}));

import ResendNotice from "@/app/ui/resend-notice";
import ResendButton from "@/app/ui/resend-button";

describe("인증 코드 재전송 결과", () => {
  test("보냄은 상태(role=status), 한도·실패는 경고(role=alert), 값이 없거나 모르면 아무것도", () => {
    const { rerender, container } = render(<ResendNotice resent="1" />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "새 코드를 보냈습니다",
    );
    rerender(<ResendNotice resent="limit" />);
    expect(screen.getByRole("alert")).toHaveTextContent("너무 자주");
    rerender(<ResendNotice resent="error" />);
    expect(screen.getByRole("alert")).toHaveTextContent("보내지 못했습니다");
    rerender(<ResendNotice resent="이상한값" />);
    expect(container).toBeEmptyDOMElement();
  });

  test("보내는 동안 버튼은 '보내는 중…'이고 다시 누를 수 없음", () => {
    render(
      <form>
        <ResendButton />
      </form>,
    );
    expect(screen.getByRole("button", { name: "보내는 중…" })).toBeDisabled();
  });
});
