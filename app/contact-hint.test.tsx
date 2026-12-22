import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/site-config", () => ({ getContactEmail: vi.fn() }));

import ContactHint from "@/app/contact-hint";
import { getContactEmail } from "@/lib/site-config";

describe("ContactHint(로그인·가입·점검 화면 아래 문의 안내)", () => {
  test("문의 이메일이 있으면 /contact 링크", async () => {
    vi.mocked(getContactEmail).mockResolvedValue("help@example.com");
    render(await ContactHint());
    expect(screen.getByRole("link", { name: "문의하기" })).toHaveAttribute(
      "href",
      "/contact",
    );
  });
  test("없으면 아무것도 그리지 않음", async () => {
    vi.mocked(getContactEmail).mockResolvedValue("");
    expect(await ContactHint()).toBeNull();
  });
});
