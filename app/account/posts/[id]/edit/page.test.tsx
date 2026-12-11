import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/dal", () => ({
  getSession: vi.fn(async () => ({ role: "member", userId: "u1" })),
}));
vi.mock("../../post-editor", () => ({
  default: () => <form aria-label="편집기" />,
}));
const getMyPost = vi.fn();
vi.mock("@/lib/member-posts", () => ({
  getMyPost: (...a: unknown[]) => getMyPost(...a),
  HIDDEN_POST_ERROR:
    "신고 검토로 가려진 글은 수정할 수 없습니다. 관리자가 해제하면 다시 수정할 수 있어요.",
}));

import EditPostPage from "@/app/account/posts/[id]/edit/page";

const post = (hiddenAt: Date | null) => ({
  id: "p1",
  title: "글",
  content: "본문",
  status: "published",
  slug: "s",
  hiddenAt,
  feedTags: [],
});

describe("글 수정 — 신고로 가려진 글", () => {
  test("가려진 글이면 편집기 대신 안내", async () => {
    getMyPost.mockResolvedValueOnce(post(new Date()));
    render(await EditPostPage({ params: Promise.resolve({ id: "p1" }) }));
    expect(screen.queryByRole("form", { name: "편집기" })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(
      /신고 검토로 가려진 글은 수정할 수 없습니다/,
    );
  });

  test("가려지지 않았으면 편집기", async () => {
    getMyPost.mockResolvedValueOnce(post(null));
    render(await EditPostPage({ params: Promise.resolve({ id: "p1" }) }));
    expect(screen.getByRole("form", { name: "편집기" })).toBeInTheDocument();
  });
});
