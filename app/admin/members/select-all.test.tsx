import { describe, expect, test } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import SelectAll from "@/app/admin/members/select-all";

describe("모두 선택", () => {
  test("같은 폼(form 속성)에 묶인 선택 칸을 모두 켜고 끈다", () => {
    render(
      <>
        <form id="bulk" />
        <SelectAll formId="bulk" name="ids" />
        <input
          type="checkbox"
          form="bulk"
          name="ids"
          value="a"
          aria-label="a 선택"
        />
        <input
          type="checkbox"
          form="bulk"
          name="ids"
          value="b"
          aria-label="b 선택"
        />
        <input type="checkbox" name="other" aria-label="다른 칸" />
      </>,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "모두 선택" }));
    expect(screen.getByRole("checkbox", { name: "a 선택" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "b 선택" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "다른 칸" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "모두 선택" }));
    expect(screen.getByRole("checkbox", { name: "a 선택" })).not.toBeChecked();
  });
});
