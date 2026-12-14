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
const counts = vi.hoisted(() => ({ visible: 2, shown: 0 }));
const page = vi.hoisted(() => ({ items: [] as unknown[], hasMore: false }));
vi.mock("@/lib/feeds", () => ({
  searchFeeds: vi.fn(async () => page), // 기본: 숨긴 회원의 글만 있던 태그(빈 첫 쪽)
  countFeedsByTag: vi.fn(async (_s: string, _r: string, ex?: string[]) =>
    ex ? counts.shown : counts.visible,
  ),
}));
vi.mock("@/app/feed/(list)/actions", () => ({ loadFeeds: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import TagPage from "@/app/feed/tags/[slug]/page";
import { searchFeeds } from "@/lib/feeds";

const props = { params: Promise.resolve({ slug: "리액트" }) };

describe("태그 페이지", () => {
  test("숨긴 회원 제외로 비었어도 태그는 있음(404 아님), 이 태그 RSS 링크", async () => {
    render(await TagPage(props));
    expect(searchFeeds).toHaveBeenCalledWith({
      tag: "리액트",
      role: "member",
      excludeAuthorIds: ["muted-1"],
    });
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

  test("글이 많으면 첫 쪽만 + 더보기, 글 수는 전체(숨긴 회원 제외) 기준", async () => {
    counts.shown = 31;
    page.items = [
      {
        id: "f1",
        slug: "s1",
        title: "첫 글",
        summary: null,
        createdAt: new Date("2026-12-01"),
        publishedAt: new Date("2026-12-01"),
        viewCount: 0,
        visibility: "public",
        author: null,
        feedTags: [],
      },
    ];
    page.hasMore = true;
    render(await TagPage(props));
    expect(screen.getByText("태그 · 31편")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /첫 글/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "더보기" })).toBeInTheDocument();
    page.items = [];
    page.hasMore = false;
    counts.shown = 0;
  });

  test("볼 수 있는 글이 아예 없으면 404(비공개 전용 태그 은닉)", async () => {
    counts.visible = 0;
    await expect(TagPage(props)).rejects.toThrow("NOT_FOUND");
  });
});
