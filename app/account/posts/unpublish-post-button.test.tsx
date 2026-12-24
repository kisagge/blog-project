import { describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
}));
const action = vi.hoisted(() =>
  vi.fn(async () => ({ ok: true }) as { ok: boolean; error?: string }),
);
vi.mock("./actions", () => ({ unpublishPostAction: action }));

import UnpublishPostButton from "@/app/account/posts/unpublish-post-button";

HTMLDialogElement.prototype.showModal = vi.fn(function (
  this: HTMLDialogElement,
) {
  this.setAttribute("open", "");
});
HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
  this.removeAttribute("open");
});

async function confirm() {
  fireEvent.click(screen.getByRole("button", { name: "‘내 글’ 게시 취소" }));
  await act(async () => {
    fireEvent.click(
      screen.getByRole("button", { name: "게시 취소", hidden: true }),
    );
  });
}

describe("게시 취소 버튼", () => {
  test("확인하면 내리고 내 글(임시저장 목록)으로", async () => {
    render(<UnpublishPostButton id="p1" title="내 글" />);
    await confirm();
    expect(action).toHaveBeenCalledWith("p1");
    expect(push).toHaveBeenCalledWith("/account/posts");
  });

  test("내릴 수 없으면(임시저장 가득 등) 이유를 알림", async () => {
    action.mockResolvedValueOnce({
      ok: false,
      error: "임시저장은 최대 3개까지 가능합니다.",
    });
    push.mockClear();
    render(<UnpublishPostButton id="p1" title="내 글" />);
    await confirm();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "임시저장은 최대 3개까지",
    );
    expect(push).not.toHaveBeenCalled();
  });
});
