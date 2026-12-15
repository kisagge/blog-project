import { describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const act = vi.hoisted(() => vi.fn(async () => ({ done: true })));
vi.mock("@/app/account/actions", () => ({
  logoutOtherMemberSessionsAction: act,
}));

import MemberSessionsForm from "@/app/account/member-sessions-form";

describe("다른 모든 기기에서 로그아웃 폼", () => {
  test("제목으로 이름 붙은 영역, 버튼은 설명과 연결, 끝나면 상태로 알림", async () => {
    render(<MemberSessionsForm />);
    expect(
      screen.getByRole("region", { name: "로그인한 기기" }),
    ).toBeInTheDocument();
    const btn = screen.getByRole("button", {
      name: "다른 모든 기기에서 로그아웃",
    });
    expect(btn).toHaveAccessibleDescription(/다른 기기·브라우저의 로그인을/);
    fireEvent.click(btn);
    expect(
      await screen.findByText("다른 기기의 로그인을 모두 종료했습니다."),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("모두 종료했습니다");
    expect(act).toHaveBeenCalledTimes(1);
  });
});
