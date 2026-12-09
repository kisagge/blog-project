import { describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const { setAdminNicknameAction } = vi.hoisted(() => ({
  setAdminNicknameAction: vi.fn(),
}));
vi.mock("@/app/admin/site-actions", () => ({ setAdminNicknameAction }));

import AdminNicknameForm from "@/app/admin/settings/admin-nickname-form";

const submit = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
  });
};

describe("AdminNicknameForm", () => {
  test("입력칸은 라벨·설명과 연결, 회원과 겹치면 오류(role=alert)·aria-invalid", async () => {
    setAdminNicknameAction.mockResolvedValueOnce({
      errors: { nickname: ["이미 사용 중인 닉네임입니다."] },
      values: { nickname: "운 영 자" },
    });
    render(<AdminNicknameForm initial="관리자" />);
    const input = screen.getByRole("textbox", { name: "관리자 닉네임" });
    expect(input).toHaveAccessibleDescription(/댓글 작성 시 표시되는 이름/);
    expect(input).toHaveValue("관리자");
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "이미 사용 중인 닉네임입니다.",
    );
    // 제출 뒤 결과값으로 칸을 다시 그리므로(key) 새로 찾는다
    const after = screen.getByRole("textbox", { name: "관리자 닉네임" });
    expect(after).toHaveAttribute("aria-invalid", "true");
    expect(after).toHaveAccessibleDescription(/이미 사용 중인 닉네임/);
    expect(screen.getByRole("textbox", { name: "관리자 닉네임" })).toHaveValue(
      "운 영 자",
    ); // 입력 유지
  });

  test("저장되면 정리된 닉네임으로 칸을 바꾸고 상태 메시지(role=status)", async () => {
    setAdminNicknameAction.mockResolvedValueOnce({
      done: true,
      values: { nickname: "블로그 주인" },
    });
    render(<AdminNicknameForm initial="관리자" />);
    await submit();
    expect(await screen.findByRole("status")).toHaveTextContent("저장했습니다");
    expect(screen.getByRole("textbox", { name: "관리자 닉네임" })).toHaveValue(
      "블로그 주인",
    );
    expect(
      screen.getByRole("textbox", { name: "관리자 닉네임" }),
    ).not.toHaveAttribute("aria-invalid");
  });
});
