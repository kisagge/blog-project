import { describe, expect, test, vi, beforeEach, afterEach } from "vitest";
import { screen, fireEvent, act, cleanup } from "@testing-library/react";
import { renderFeed } from "@/test/render-feed";

const { addCommentAction } = vi.hoisted(() => ({ addCommentAction: vi.fn() }));
vi.mock("./comment-actions", () => ({ addCommentAction }));

import CommentForm from "./comment-form";

const KEY = "byjang-draft:member:comment:f1";

beforeEach(() => {
  localStorage.clear();
  addCommentAction.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("CommentForm 자동저장/복원", () => {
  test("입력 → 디바운스 후 초안 저장(최상위 박스)", () => {
    vi.useFakeTimers();
    renderFeed(<CommentForm feedId="f1" slug="s" canParticipate />);
    fireEvent.change(screen.getByPlaceholderText("댓글을 입력하세요"), {
      target: { value: "잃어버리면 안 되는 긴 댓글" },
    });
    act(() => vi.advanceTimersByTime(600));
    expect(localStorage.getItem(KEY)).toContain("잃어버리면 안 되는 긴 댓글");
  });

  test("마운트 시 저장된 초안 복원", () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ savedAt: Date.now(), data: "복원될 내용" }),
    );
    renderFeed(<CommentForm feedId="f1" slug="s" canParticipate />);
    expect(
      (screen.getByPlaceholderText("댓글을 입력하세요") as HTMLTextAreaElement)
        .value,
    ).toBe("복원될 내용");
  });

  test("답글 폼(parentId)은 자동저장 안 함", () => {
    vi.useFakeTimers();
    renderFeed(
      <CommentForm feedId="f1" slug="s" parentId="c1" canParticipate />,
    );
    fireEvent.change(screen.getByPlaceholderText("댓글을 입력하세요"), {
      target: { value: "답글 내용" },
    });
    act(() => vi.advanceTimersByTime(600));
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  test("제출 성공 시 초안 삭제", async () => {
    addCommentAction.mockResolvedValue({ comment: { id: "x" } });
    localStorage.setItem(
      KEY,
      JSON.stringify({ savedAt: Date.now(), data: "제출될 내용" }),
    );
    renderFeed(<CommentForm feedId="f1" slug="s" canParticipate />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "댓글 등록" }));
    });
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});

describe("CommentForm 접근성", () => {
  test("입력칸에 이름(댓글/답글 입력), 오류는 입력과 연결(aria-invalid·describedby)", async () => {
    addCommentAction.mockResolvedValueOnce({
      error: "이 글에는 댓글을 달 수 없습니다.",
    });
    renderFeed(<CommentForm feedId="f1" slug="s" canParticipate />);
    const box = screen.getByRole("textbox", { name: "댓글 입력" });
    fireEvent.change(box, { target: { value: "안녕" } });
    await act(async () => {
      fireEvent.submit(box.closest("form")!);
    });
    const alert = await screen.findByRole("alert");
    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(box.getAttribute("aria-describedby")).toBe(alert.id);
  });

  test("답글 창을 열면 바로 입력칸으로 포커스", () => {
    renderFeed(
      <CommentForm
        feedId="f1"
        slug="s"
        parentId="c1"
        canParticipate
        placeholder="답글을 입력하세요"
      />,
    );
    expect(screen.getByRole("textbox", { name: "답글 입력" })).toHaveFocus();
  });
});
