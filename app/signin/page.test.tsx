import { describe, expect, test, vi } from "vitest";
import { render } from "@testing-library/react";

vi.mock("@/lib/turnstile", () => ({ turnstileSiteKey: () => undefined }));
vi.mock("./actions", () => ({ signin: vi.fn() }));
vi.mock("@/app/contact-hint", () => ({ default: () => null }));

import SigninPage from "@/app/signin/page";

const nextInput = (c: HTMLElement) =>
  c.querySelector<HTMLInputElement>('input[type="hidden"][name="next"]');

describe("로그인 화면", () => {
  test("돌아갈 경로가 사이트 안이면 폼에 담아 보낸다", async () => {
    const { container } = render(
      await SigninPage({ searchParams: Promise.resolve({ next: "/feed/a" }) }),
    );
    expect(nextInput(container)?.value).toBe("/feed/a");
  });

  test("바깥 주소는 버린다(오픈 리다이렉트 방지)", async () => {
    const { container } = render(
      await SigninPage({
        searchParams: Promise.resolve({ next: "//evil.example" }),
      }),
    );
    expect(nextInput(container)).toBeNull();
  });
});
