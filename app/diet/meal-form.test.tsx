import { describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("./actions", () => ({
  addMealAction: vi.fn(async () => ({ done: true })),
  searchFoodsAction: vi.fn(async () => []),
}));

import MealForm from "./meal-form";

const frequent = [
  { name: "닭가슴살 100g", kcal: 165, proteinG: 31, carbsG: null, fatG: null },
  { name: "프로틴 쉐이크", kcal: 130, proteinG: 24, carbsG: null, fatG: null },
];

describe("음식 추가 — 자주 먹는 음식·양 배수", () => {
  test("자주 먹는 음식을 누르면 이름·칼로리·단백질이 채워지고 칼로리 칸으로", () => {
    render(
      <MealForm
        date="2026-12-28"
        defaultMeal="lunch"
        frequentFoods={frequent}
      />,
    );
    const group = screen.getByRole("list", { name: "자주 먹는 음식" });
    fireEvent.click(
      screen.getAllByRole("button", { name: /닭가슴살 100g/ })[0],
    );
    expect(group).toBeInTheDocument();
    expect(screen.getByLabelText("음식 이름")).toHaveValue("닭가슴살 100g");
    expect(screen.getByLabelText("칼로리(kcal)")).toHaveValue("165");
    expect(screen.getByLabelText("단백질(g)")).toHaveValue("31");
    expect(screen.getByLabelText("칼로리(kcal)")).toHaveFocus();
  });

  test("양 배수는 처음 값 기준(누를 때마다 곱해지지 않음), 직접 고치면 그 값이 기준", () => {
    render(
      <MealForm
        date="2026-12-28"
        defaultMeal="lunch"
        frequentFoods={frequent}
      />,
    );
    fireEvent.click(
      screen.getAllByRole("button", { name: /닭가슴살 100g/ })[0],
    );
    const amount = screen.getByRole("group", { name: "양" });
    expect(amount).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "×2" }));
    fireEvent.click(screen.getByRole("button", { name: "×1.5" }));
    expect(screen.getByLabelText("칼로리(kcal)")).toHaveValue("248");
    expect(screen.getByLabelText("단백질(g)")).toHaveValue("46.5");
    expect(screen.getByRole("button", { name: "×1.5" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.change(screen.getByLabelText("칼로리(kcal)"), {
      target: { value: "200" },
    });
    expect(screen.getByRole("button", { name: "×1" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "×0.5" }));
    expect(screen.getByLabelText("칼로리(kcal)")).toHaveValue("100");
    expect(screen.getByLabelText("단백질(g)")).toHaveValue("23.3"); // 46.5 × 0.5
  });

  test("숫자가 비어 있으면 양 버튼을 숨김, 자주 먹는 음식이 없으면 목록도 없음", () => {
    render(
      <MealForm date="2026-12-28" defaultMeal="lunch" frequentFoods={[]} />,
    );
    expect(screen.queryByRole("group", { name: "양" })).toBeNull();
    expect(screen.queryByRole("list", { name: "자주 먹는 음식" })).toBeNull();
  });
});

describe("추가 결과 안내", () => {
  test("추가하면 끼니·음식 이름을 넣어 안내(같은 문구 반복으로 안 읽히는 일 없게)", async () => {
    const { waitFor } = await import("@testing-library/react");
    render(
      <MealForm
        date="2026-12-28"
        defaultMeal="lunch"
        frequentFoods={frequent}
      />,
    );
    fireEvent.click(
      screen.getAllByRole("button", { name: /닭가슴살 100g/ })[0],
    );
    fireEvent.click(screen.getByRole("button", { name: "추가" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "점심에 추가했습니다: ‘닭가슴살 100g’",
      ),
    );
  });
});

describe("탄수화물·지방", () => {
  test("선택 칸 — 자주 먹는 음식을 고르면 적어 둔 탄수·지방도 채움(빈 값은 비움)", () => {
    render(
      <MealForm
        date="2026-12-28"
        defaultMeal="lunch"
        frequentFoods={[
          { name: "현미밥", kcal: 300, proteinG: 6, carbsG: 65, fatG: null },
        ]}
      />,
    );
    fireEvent.click(screen.getAllByRole("button", { name: /현미밥/ })[0]);
    expect(screen.getByLabelText("탄수화물(g, 선택)")).toHaveValue("65");
    expect(screen.getByLabelText("지방(g, 선택)")).toHaveValue("");
  });
});
