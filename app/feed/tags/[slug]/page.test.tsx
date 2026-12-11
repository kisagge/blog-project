import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/site-config", () => ({ guardPublicAccess: vi.fn() }));
vi.mock("@/lib/dal", () => ({
  getViewerRole: vi.fn(async () => "member"),
  getMemberSession: vi.fn(async () => ({ userId: "u1" })),
}));
vi.mock("@/lib/mutes", () => ({ getMutedIds: vi.fn(async () => ["muted-1"]) }));
vi.mock("@/lib/tags", () => ({
  getTagBySlug: vi.fn(async () => ({ name: "리액트", slug: "리액트" })),
}));
const counts = vi.hoisted(() => ({ visible: 2 }));
vi.mock("@/lib/feeds", () => ({
  getFeedsByTag: vi.fn(async () => []), // 숨긴 회원의 글만 있던 태그
  countFeedsByTag: vi.fn(async () => counts.visible),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import TagPage from "@/app/feed/tags/[slug]/page";
import { getFeedsByTag } from "@/lib/feeds";

const props = { params: Promise.resolve({ slug: "리액트" }) };

describe("태그 페이지", () => {
  test("숨긴 회원 제외로 비었어도 태그는 있음(404 아님), 이 태그 RSS 링크", async () => {
    render(await TagPage(props));
    expect(getFeedsByTag).toHaveBeenCalledWith("리액트", "member", ["muted-1"]);
    expect(
      screen.getByRole("heading", { level: 1, name: "#리액트" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "이 태그 RSS 구독" }),
    ).toHaveAttribute(
      "href",
      `/feed/tags/${encodeURIComponent("리액트")}/rss.xml`,
    );
  });

  test("볼 수 있는 글이 아예 없으면 404(비공개 전용 태그 은닉)", async () => {
    counts.visible = 0;
    await expect(TagPage(props)).rejects.toThrow("NOT_FOUND");
  });
});
