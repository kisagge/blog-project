import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const nav = vi.hoisted(() => ({ path: "/feed/hello" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path }));

import SigninLink from "@/app/signin-link";

describe("SigninLink", () => {
  test("지금 보던 화면을 돌아갈 경로로 붙인다(로그인 뒤 그 글로)", () => {
    render(<SigninLink className="x">로그인</SigninLink>);
    expect(screen.getByRole("link", { name: "로그인" })).toHaveAttribute(
      "href",
      `/signin?next=${encodeURIComponent("/feed/hello")}`,
    );
  });

  test("가입·로그인 화면에서는 그냥 /signin", () => {
    nav.path = "/signup";
    render(<SigninLink>로그인</SigninLink>);
    expect(screen.getByRole("link", { name: "로그인" })).toHaveAttribute(
      "href",
      "/signin",
    );
  });
});
