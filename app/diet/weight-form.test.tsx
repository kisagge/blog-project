import { describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("./actions", () => ({
  saveWeightAction: vi.fn(async () => ({ done: true })),
  deleteWeightAction: vi.fn(async () => undefined),
}));

import WeightForm from "./weight-form";

describe("체중 입력 — 결과 안내", () => {
  test("저장하면 저장한 값을 넣어 안내(매번 문구가 달라 다시 읽힘)", async () => {
    render(<WeightForm date="2026-12-28" kg={null} />);
    fireEvent.change(screen.getByLabelText("체중(kg)"), {
      target: { value: "72.4" },
    });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "체중 72.4kg을 저장했습니다.",
      ),
    );
  });

  test("지우면 지웠다고 안내", async () => {
    render(<WeightForm date="2026-12-28" kg={72.4} />);
    fireEvent.click(screen.getByRole("button", { name: "지우기" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "체중 기록을 지웠습니다.",
      ),
    );
  });
});
