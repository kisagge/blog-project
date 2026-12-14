import { describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const load = vi.hoisted(() => vi.fn());
vi.mock("@/app/u/[id]/actions", () => ({ loadMemberPosts: load }));

import MemberPostList from "@/app/u/[id]/member-post-list";

const post = (n: number) => ({
  id: `p${n}`,
  slug: `s${n}`,
  title: `글${n}`,
  viewCount: n,
});

describe("프로필 작성 글 더보기", () => {
  test("더보기로 다음 쪽을 이어 붙이고(중복 제외), 끝나면 버튼이 사라지며 결과를 알림", async () => {
    load.mockResolvedValueOnce({ items: [post(2), post(3)], hasMore: false });
    render(
      <MemberPostList
        authorId="u9"
        initialItems={[post(1), post(2)]}
        initialHasMore
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "더보기" }));
    await screen.findByRole("link", { name: "글3" });
    expect(load).toHaveBeenCalledWith("u9", 2);
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(
      [
        expect.stringContaining("글1"),
        expect.stringContaining("글2"),
        expect.stringContaining("글3"),
      ],
    );
    expect(screen.queryByRole("button", { name: "더보기" })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(
      "1개 더 불러왔습니다.",
    );
    expect(screen.getByRole("link", { name: "글3" })).toHaveAttribute(
      "href",
      "/feed/s3",
    );
  });
});
