import { describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const { logoutOtherAdminSessionsAction } = vi.hoisted(() => ({
  logoutOtherAdminSessionsAction: vi.fn(async () => ({ done: true })),
}));
vi.mock("@/app/admin/site-actions", () => ({ logoutOtherAdminSessionsAction }));

import AdminSessionsForm from "@/app/admin/settings/admin-sessions-form";

describe("AdminSessionsForm", () => {
  test("버튼은 설명과 연결, 완료되면 상태 메시지(role=status)", async () => {
    render(<AdminSessionsForm />);
    const btn = screen.getByRole("button", {
      name: "다른 모든 기기에서 로그아웃",
    });
    expect(btn).toHaveAccessibleDescription(/이 기기는 로그인 상태를 유지/);
    await act(async () => {
      fireEvent.click(btn);
    });
    expect(logoutOtherAdminSessionsAction).toHaveBeenCalled();
    expect(await screen.findByRole("status")).toHaveTextContent(
      /다른 기기의 관리자 로그인을 모두 종료했습니다/,
    );
  });
});
