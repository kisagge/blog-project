import { describe, expect, test } from "vitest";
import { render, screen, within } from "@testing-library/react";
import FeedStatusFilter from "@/app/admin/feed-status-filter";

describe("관리자 글 상태 필터", () => {
  test("전체·초안·예약·전체 공개·회원 공개·비공개, 지금 필터에 aria-current, 검색어는 유지(페이지는 처음으로)", () => {
    render(<FeedStatusFilter current="scheduled" q="고양이" />);
    const nav = screen.getByRole("navigation", { name: "글 상태" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual([
      "전체",
      "초안",
      "예약",
      "전체 공개",
      "회원 공개",
      "비공개",
    ]);
    expect(within(nav).getByRole("link", { name: "예약" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).getByRole("link", { name: "초안" })).toHaveAttribute(
      "href",
      `/admin/feeds?q=${encodeURIComponent("고양이")}&status=draft`,
    );
    expect(within(nav).getByRole("link", { name: "전체" })).toHaveAttribute(
      "href",
      `/admin/feeds?q=${encodeURIComponent("고양이")}`,
    );
  });
});
