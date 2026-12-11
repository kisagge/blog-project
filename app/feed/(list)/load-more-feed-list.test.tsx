import { describe, expect, test, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import LoadMoreFeedList from "@/app/feed/(list)/load-more-feed-list";
import type { FeedCard } from "@/app/feed/(list)/feed-card";

const card = (slug: string): FeedCard => ({
  slug,
  title: `글 ${slug}`,
  summary: null,
  snippet: null,
  date: "2026-12-01T00:00:00.000Z",
  viewCount: 0,
  visibility: "members",
  authorName: "작성자",
  authorId: "u1",
  tags: [],
});

describe("LoadMoreFeedList", () => {
  test("더보기로 다음 페이지를 이어 붙이고(중복 제거), 끝나면 버튼을 숨김", async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce({ items: [card("b"), card("c")], hasMore: false });
    render(
      <LoadMoreFeedList
        initialItems={[card("a"), card("b")]}
        initialHasMore
        load={load}
        empty={<p>비어 있음</p>}
      />,
    );
    await act(async () => {
      screen.getByRole("button", { name: "더보기" }).click();
    });
    expect(load).toHaveBeenCalledWith(2);
    expect(
      screen.getAllByRole("link", { name: /^글 / }).map((a) => a.textContent),
    ).toEqual(["글 a", "글 b", "글 c"]);
    expect(screen.queryByRole("button", { name: "더보기" })).toBeNull();
  });

  test("비었으면 안내", () => {
    render(
      <LoadMoreFeedList
        initialItems={[]}
        initialHasMore={false}
        load={vi.fn()}
        empty={<p>비어 있음</p>}
      />,
    );
    expect(screen.getByText("비어 있음")).toBeInTheDocument();
  });
});
