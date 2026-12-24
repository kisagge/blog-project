import { beforeEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const blockAction = vi.hoisted(() => vi.fn(async () => ({ blocked: true })));
const unblockAction = vi.hoisted(() => vi.fn(async () => ({ blocked: false })));
vi.mock("@/app/u/block-actions", () => ({ blockAction, unblockAction }));

import BlockButton from "@/app/u/block-button";

// jsdom엔 <dialog>의 showModal·close가 없다(다른 테스트와 같은 대체).
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});

describe("차단 버튼", () => {
  test("차단은 확인 창을 거쳐 실행(되돌리기 어려운 팔로우 해제가 함께 일어나므로), 결과는 상태 문구", async () => {
    render(
      <BlockButton targetId="t1" nickname="상대" initialBlocked={false} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "차단" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("팔로우");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "차단하기" }));
    });
    expect(blockAction).toHaveBeenCalledWith("t1");
    expect(screen.getByRole("status")).toHaveTextContent(
      "상대님을 차단했습니다.",
    );
    expect(
      screen.getByRole("button", { name: "차단 해제" }),
    ).toBeInTheDocument();
  });

  test("해제는 바로", async () => {
    render(<BlockButton targetId="t2" nickname="상대2" initialBlocked />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "차단 해제" }));
    });
    expect(unblockAction).toHaveBeenCalledWith("t2");
    expect(screen.getByRole("button", { name: "차단" })).toBeInTheDocument();
  });
});

describe("차단 버튼 포커스", () => {
  test("차단·해제 뒤에도 포커스가 바뀐 버튼에 남는다(사라져 페이지 처음으로 가지 않게)", async () => {
    render(<BlockButton targetId="t3" nickname="상대3" initialBlocked />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "차단 해제" }));
    });
    expect(screen.getByRole("button", { name: "차단" })).toHaveFocus();
  });
});
