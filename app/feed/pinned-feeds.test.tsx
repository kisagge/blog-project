import { describe, expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
import PinnedFeeds from "./pinned-feeds";

describe("고정된 글", () => {
  test("제목·요약 링크 목록, 없으면 아무것도 그리지 않음", () => {
    const { rerender } = render(
      <PinnedFeeds
        items={[{ slug: "notice", title: "공지", summary: "먼저 읽어 주세요" }]}
      />,
    );
    expect(
      screen.getByRole("region", { name: "고정된 글" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /공지/ })).toHaveAttribute(
      "href",
      "/feed/notice",
    );
    rerender(<PinnedFeeds items={[]} />);
    expect(screen.queryByRole("region", { name: "고정된 글" })).toBeNull();
  });
});
