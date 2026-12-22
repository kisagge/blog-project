import { describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/lib/site-config", () => ({ getContactEmail: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

import ContactPage from "@/app/contact/page";
import ContactEmail from "@/app/contact/contact-email";
import { getContactEmail } from "@/lib/site-config";

describe("문의(/contact)", () => {
  test("문의 이메일이 없으면 404(빈 화면으로 보내지 않게)", async () => {
    vi.mocked(getContactEmail).mockResolvedValue("");
    await expect(ContactPage()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  test("h1 문의 + 안내, 주소는 HTML에 그대로 넣지 않음(봇 수집 방지)", async () => {
    vi.mocked(getContactEmail).mockResolvedValue("help@example.com");
    const { container } = render(await ContactPage());
    expect(
      screen.getByRole("heading", { level: 1, name: "문의" }),
    ).toBeInTheDocument();
    expect(container.innerHTML).not.toContain("help@example.com");
    expect(
      screen.getByRole("button", { name: "이메일 주소 보기" }),
    ).toBeInTheDocument();
  });
});

describe("ContactEmail", () => {
  test("버튼을 누르면 mailto 링크로 바뀌고 포커스가 링크로", async () => {
    const encoded = Buffer.from(
      "help@example.com".split("").reverse().join(""),
    ).toString("base64");
    render(<ContactEmail encoded={encoded} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "이메일 주소 보기" }));
    });
    const link = screen.getByRole("link", { name: "help@example.com" });
    expect(link).toHaveAttribute("href", "mailto:help@example.com");
    expect(link).toHaveFocus();
  });
});
