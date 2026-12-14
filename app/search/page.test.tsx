import { describe, expect, test, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

const st = vi.hoisted(() => ({ role: "member", result: null as unknown }));
vi.mock("@/lib/site-config", () => ({ guardPublicAccess: vi.fn() }));
vi.mock("@/lib/dal", () => ({
  getViewerRole: vi.fn(async () => st.role),
  getMemberSession: vi.fn(async () =>
    st.role === "member" ? { userId: "u1" } : null,
  ),
}));
vi.mock("@/lib/mutes", () => ({ getMutedIds: vi.fn(async () => []) }));
vi.mock("@/lib/search", () => ({ searchSite: vi.fn(async () => st.result) }));
vi.mock("./search-feed-list", () => ({
  default: ({ initialItems }: { initialItems: { title: string }[] }) => (
    <ul>
      {initialItems.map((i) => (
        <li key={i.title}>{i.title}</li>
      ))}
    </ul>
  ),
}));

import SearchPage, { metadata } from "@/app/search/page";

// 검색 함수가 돌려주는 글 행(페이지가 카드로 바꿈)
const card = (title: string) => ({
  id: title,
  slug: title,
  title,
  summary: null,
  createdAt: new Date("2026-12-01"),
  publishedAt: new Date("2026-12-01"),
  viewCount: 0,
  visibility: "public",
  author: null,
  feedTags: [],
});
const props = (q?: string) => ({
  searchParams: Promise.resolve(q === undefined ? {} : { q }),
});

describe("검색 페이지", () => {
  test("검색 폼: role=search, 이름 붙은 입력, 검색어 유지", async () => {
    st.result = null;
    render(await SearchPage(props()));
    const form = screen.getByRole("search");
    expect(
      within(form).getByRole("searchbox", { name: "검색어" }),
    ).toHaveAttribute("name", "q");
    expect(
      within(form).getByRole("button", { name: "검색" }),
    ).toBeInTheDocument();
  });

  test("결과: 글·시리즈·태그·회원 영역(제목·개수), 링크", async () => {
    st.role = "member";
    st.result = {
      query: "리액트",
      posts: { items: [card("리액트 공개 글")], hasMore: false },
      series: [{ slug: "react-series", title: "리액트 입문 시리즈", count: 2 }],
      tags: [{ name: "리액트", slug: "리액트", count: 3 }],
      members: [{ id: "u9", nickname: "리액터", avatarUrl: null, bio: null }],
    };
    render(await SearchPage(props("리액트")));
    expect(screen.getByRole("searchbox", { name: "검색어" })).toHaveValue(
      "리액트",
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "‘리액트’ 검색 결과" }),
    ).toBeInTheDocument();
    const posts = screen.getByRole("region", { name: /^글/ });
    expect(posts).toHaveTextContent("리액트 공개 글");
    expect(
      screen.getByRole("link", { name: /리액트 입문 시리즈/ }),
    ).toHaveAttribute("href", "/series/react-series");
    expect(screen.getByRole("link", { name: /#리액트/ })).toHaveAttribute(
      "href",
      `/feed/tags/${encodeURIComponent("리액트")}`,
    );
    expect(screen.getByRole("link", { name: "리액터" })).toHaveAttribute(
      "href",
      "/u/u9",
    );
  });

  test("결과가 하나도 없으면 안내, 비회원에겐 회원 영역 없음", async () => {
    st.role = "anon";
    st.result = {
      query: "없는말",
      posts: { items: [], hasMore: false },
      series: [],
      tags: [],
      members: null,
    };
    render(await SearchPage(props("없는말")));
    expect(
      screen.getByText("‘없는말’에 대한 결과가 없습니다."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /^회원/ })).toBeNull();
  });

  test("검색 결과 페이지는 색인 제외", () => {
    expect(metadata.robots).toMatchObject({ index: false });
  });
});
