import { describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("./actions", () => ({
  copyFromDateAction: vi.fn(async () => ({
    done: true,
    message: "아침 2개를 가져왔습니다.",
  })),
}));

import CopyFromDate from "./copy-from-date";

describe("다른 날에서 가져오기", () => {
  test("날짜 기본값은 지난주 같은 요일, 끼니는 전체 — 가져오면 결과 안내", async () => {
    render(<CopyFromDate date="2026-12-28" />);
    expect(screen.getByLabelText("가져올 날짜")).toHaveValue("2026-12-21");
    expect(screen.getByLabelText("가져올 끼니")).toHaveValue("all");
    fireEvent.change(screen.getByLabelText("가져올 날짜"), {
      target: { value: "2026-12-14" },
    });
    fireEvent.change(screen.getByLabelText("가져올 끼니"), {
      target: { value: "lunch" },
    });
    fireEvent.click(screen.getByRole("button", { name: "가져오기" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "아침 2개를 가져왔습니다.",
      ),
    );
    // 고른 날짜는 제출 뒤에도 그대로(React 19 폼 초기화에 기본값으로 돌아가지 않게)
    expect(screen.getByLabelText("가져올 날짜")).toHaveValue("2026-12-14");
    expect(screen.getByLabelText("가져올 끼니")).toHaveValue("lunch");
  });
});
