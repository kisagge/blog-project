import { describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("./actions", () => ({
  addSetAction: vi.fn(async () => ({
    done: true,
    message: "스쿼트 2세트: 100kg × 5회를 추가했습니다.",
  })),
  searchExercisesAction: vi.fn(async () => [
    { name: "스쿼트", weightKg: 100, reps: 5 },
  ]),
}));

import WorkoutForm from "./workout-form";
import { addSetAction } from "./actions";

describe("운동 세트 추가", () => {
  test("종목을 치면 전에 한 종목 → 고르면 지난번 무게·횟수, 추가해도 값이 남아 같은 세트를 바로 또", async () => {
    render(<WorkoutForm date="2026-12-28" />);
    fireEvent.change(screen.getByLabelText("종목"), {
      target: { value: "스쿼" },
    });
    const pick = await screen.findByRole("button", { name: /스쿼트/ });
    fireEvent.click(pick);
    expect(screen.getByLabelText("종목")).toHaveValue("스쿼트");
    expect(screen.getByLabelText("무게(kg)")).toHaveValue("100");
    expect(screen.getByLabelText("횟수")).toHaveValue("5");
    fireEvent.click(screen.getByRole("button", { name: "세트 추가" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "스쿼트 2세트: 100kg × 5회를 추가했습니다.",
      ),
    );
    const sent = vi.mocked(addSetAction).mock.calls[0][2] as FormData; // (날짜, 상태, 폼)
    expect([
      sent.get("exercise"),
      sent.get("weightKg"),
      sent.get("reps"),
    ]).toEqual(["스쿼트", "100", "5"]);
    expect(screen.getByLabelText("종목")).toHaveValue("스쿼트");
    expect(screen.getByLabelText("횟수")).toHaveValue("5");
  });
});
