import { describe, expect, test, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

vi.mock("@/lib/dal", () => ({
  getSession: vi.fn(async () => ({ role: "member", userId: "u1" })),
}));
vi.mock("./delete-post-button", () => ({ default: () => null }));
vi.mock("@/lib/member-posts", () => ({
  DRAFT_LIMIT: 3,
  listMyDrafts: vi.fn(async () => []),
  listMyPosts: vi.fn(async () => [
    {
      id: "p1",
      slug: "ok",
      title: "보이는 글",
      viewCount: 3,
      publishedAt: new Date(),
      hiddenAt: null,
    },
    {
      id: "p2",
      slug: "hid",
      title: "가려진 글",
      viewCount: 1,
      publishedAt: new Date(),
      hiddenAt: new Date(),
    },
  ]),
}));

import MyPostsPage from "@/app/account/posts/page";

describe("내 글 — 신고로 가려진 글", () => {
  test("가려진 글은 열 수 없는 링크·수정 링크 대신 '가려짐'과 안내", async () => {
    render(await MyPostsPage());
    const hidden = screen.getByText("가려진 글").closest("li")!;
    expect(within(hidden).queryAllByRole("link")).toHaveLength(0);
    expect(within(hidden).getByText("가려짐")).toBeInTheDocument();
    expect(hidden).toHaveTextContent(/신고 검토로 가려져/);
    const shown = screen.getByText("보이는 글").closest("li")!;
    expect(
      within(shown).getByRole("link", { name: "보이는 글" }),
    ).toHaveAttribute("href", "/feed/ok");
    expect(
      within(shown).getByRole("link", { name: "수정" }),
    ).toBeInTheDocument();
  });
});
