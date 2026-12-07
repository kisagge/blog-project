import { afterEach, describe, expect, test } from "vitest";
import { render } from "@testing-library/react";
import PrintTheme from "@/app/print-theme";

afterEach(() => document.documentElement.setAttribute("data-theme", "brand"));

describe("PrintTheme", () => {
  test("인쇄 직전 라이트 테마로, 인쇄 후 원래 테마로(저장값은 건드리지 않음)", () => {
    document.documentElement.setAttribute("data-theme", "brand");
    localStorage.setItem("theme", "brand");
    render(<PrintTheme />);
    window.dispatchEvent(new Event("beforeprint"));
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    window.dispatchEvent(new Event("afterprint"));
    expect(document.documentElement.getAttribute("data-theme")).toBe("brand");
    expect(localStorage.getItem("theme")).toBe("brand");
  });

  test("인쇄 중 beforeprint가 한 번 더 와도(PDF 저장·대화상자 재열기) 원래 테마로 복원", () => {
    document.documentElement.setAttribute("data-theme", "dark");
    render(<PrintTheme />);
    window.dispatchEvent(new Event("beforeprint"));
    window.dispatchEvent(new Event("beforeprint"));
    window.dispatchEvent(new Event("afterprint"));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  test("afterprint만 오면(인쇄 전환 없음) 아무것도 바꾸지 않음", () => {
    document.documentElement.setAttribute("data-theme", "dark");
    render(<PrintTheme />);
    window.dispatchEvent(new Event("afterprint"));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  test("언마운트하면 리스너 해제", () => {
    document.documentElement.setAttribute("data-theme", "dark");
    const { unmount } = render(<PrintTheme />);
    unmount();
    window.dispatchEvent(new Event("beforeprint"));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });
});
