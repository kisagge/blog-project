import { describe, expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
import SearchLink from "@/app/search-link";

describe("헤더 검색 링크", () => {
  test("아이콘만 있는 링크라 이름(검색)이 붙어 있고 /search로", () => {
    render(<SearchLink />);
    expect(screen.getByRole("link", { name: "검색" })).toHaveAttribute(
      "href",
      "/search",
    );
  });
});
