import { describe, expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
import AdminPostTools from "@/app/feed/admin-post-tools";

describe("관리자 글 도구(글 상세)", () => {
  test("읽다가 바로 고칠 수 있게 수정·수정 이력 링크, 인쇄에서는 숨김", () => {
    const { container } = render(<AdminPostTools id="f1" title="첫 글" />);
    expect(screen.getByRole("link", { name: "수정" })).toHaveAttribute(
      "href",
      "/admin/f1/edit",
    );
    expect(screen.getByRole("link", { name: "수정 이력" })).toHaveAttribute(
      "href",
      "/admin/f1/revisions",
    );
    expect(
      screen.getByRole("navigation", { name: "관리자 글 도구: 첫 글" }),
    ).toBeInTheDocument();
    expect(container.firstElementChild).toHaveClass("print:hidden");
  });
});
