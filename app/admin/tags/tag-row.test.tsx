import { beforeEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const { renameTagAction, mergeTagAction, deleteTagAction } = vi.hoisted(() => ({
  renameTagAction: vi.fn(),
  mergeTagAction: vi.fn(),
  deleteTagAction: vi.fn(async () => {}),
}));
vi.mock("@/app/admin/tags/actions", () => ({
  renameTagAction,
  mergeTagAction,
  deleteTagAction,
}));

import TagRow from "@/app/admin/tags/tag-row";

const tag = { id: "t1", name: "넥스트", slug: "넥스트", count: 3 };

beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});

describe("TagRow", () => {
  test("태그 페이지 링크·글 수, 관리 펼침에 이름 변경·합치기 폼(이름표)·삭제 버튼", () => {
    render(<TagRow tag={tag} />);
    expect(screen.getByRole("link", { name: "넥스트" })).toHaveAttribute(
      "href",
      "/feed/tags/%EB%84%A5%EC%8A%A4%ED%8A%B8",
    );
    expect(screen.getByText("글 3")).toBeInTheDocument();
    expect(screen.getByText("‘넥스트’ 관리")).toBeInTheDocument(); // summary
    expect(screen.getByLabelText("새 이름")).toHaveValue("넥스트");
    expect(screen.getByLabelText("합칠 태그")).toHaveAttribute(
      "list",
      "tag-names",
    );
    expect(
      screen.getByRole("button", { name: "‘넥스트’ 태그 삭제" }),
    ).toBeInTheDocument();
  });

  test("이름 변경 오류는 입력에 연결(role=alert)", async () => {
    renameTagAction.mockResolvedValueOnce({
      errors: { name: ["이미 있는 태그입니다."] },
      values: { name: "리액트" },
    });
    render(<TagRow tag={tag} />);
    await act(async () => {
      fireEvent.submit(screen.getByLabelText("새 이름").closest("form")!);
    });
    const input = screen.getByLabelText("새 이름");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription(/이미 있는 태그/);
    expect(input).toHaveValue("리액트"); // 입력 유지
  });

  test("삭제는 확인 후 deleteTagAction(id)", async () => {
    render(<TagRow tag={tag} />);
    fireEvent.click(screen.getByRole("button", { name: "‘넥스트’ 태그 삭제" }));
    const dialog = screen.getByRole("dialog", {
      name: "‘넥스트’ 태그를 삭제할까요?",
    });
    expect(dialog).toHaveTextContent("글 3개");
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "삭제" }).at(-1)!);
    });
    expect(deleteTagAction).toHaveBeenCalledWith("t1");
  });
});
