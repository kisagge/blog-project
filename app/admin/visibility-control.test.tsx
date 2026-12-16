import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import VisibilityControl from "@/app/admin/visibility-control";

describe("공개 범위 버튼", () => {
  test("목록에서 어느 글의 버튼인지 이름에 담는다(보이는 글자 '전체 공개'도 이름에 포함), 대화상자를 연다고 알림", () => {
    render(
      <VisibilityControl value="public" onSelect={vi.fn()} label="첫 글" />,
    );
    const btn = screen.getByRole("button", {
      name: "전체 공개 — 첫 글 공개 범위 바꾸기",
    });
    expect(btn).toHaveAttribute("aria-haspopup", "dialog");
  });

  test("label이 없으면 지금처럼 보이는 글자만", () => {
    render(<VisibilityControl value="private" onSelect={vi.fn()} />);
    expect(screen.getByRole("button", { name: "비공개" })).toBeInTheDocument();
  });
});
