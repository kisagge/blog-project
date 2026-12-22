import { describe, expect, test, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

vi.mock("@/lib/dal", () => ({ verifySession: vi.fn() }));
vi.mock("@/lib/admin-members", () => ({
  listRecentComments: vi.fn(async () => ({
    items: [
      {
        id: "c1",
        content: "문제 댓글 내용",
        createdAt: new Date("2026-12-20T03:00:00Z"),
        hiddenAt: null,
        deletedAt: null,
        user: { id: "u1", nickname: "작성자1", role: "member" },
        feed: { slug: "post-a", title: "글 A" },
      },
      {
        id: "c2",
        content: "가려진 댓글",
        createdAt: new Date("2026-12-19T03:00:00Z"),
        hiddenAt: new Date(),
        deletedAt: null,
        user: { id: "u2", nickname: "작성자2", role: "member" },
        feed: { slug: "post-b", title: "글 B" },
      },
      {
        id: "c3",
        content: "관리자 답글",
        createdAt: new Date("2026-12-18T03:00:00Z"),
        hiddenAt: null,
        deletedAt: null,
        user: { id: "admin", nickname: "관리자", role: "admin" },
        feed: { slug: "post-b", title: "글 B" },
      },
    ],
    total: 3,
    pageSize: 30,
  })),
}));
vi.mock("@/app/feed/admin-moderation-button", () => ({
  default: ({ hidden, label }: { hidden: boolean; label: string }) => (
    <button>
      {hidden ? "숨김 해제" : "숨김"}: {label}
    </button>
  ),
}));

import AdminCommentsPage from "@/app/admin/comments/page";
import { verifySession } from "@/lib/dal";

describe("관리자 최근 댓글(/admin/comments)", () => {
  test("관리자 확인 후 최근 댓글 목록 — 작성자(회원 상세로)·글(댓글 위치로)·숨김 표시·바로 숨김", async () => {
    render(await AdminCommentsPage({ searchParams: Promise.resolve({}) }));
    expect(verifySession).toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { level: 1, name: "최근 댓글" }),
    ).toBeInTheDocument();
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(3);
    const first = within(items[0]);
    expect(first.getByText("문제 댓글 내용")).toBeInTheDocument();
    expect(first.getByRole("link", { name: "작성자1" })).toHaveAttribute(
      "href",
      "/admin/members/u1",
    );
    expect(
      first.getByRole("link", { name: "글 A" }).getAttribute("href"),
    ).toContain("/feed/post-a");
    expect(first.getByRole("button", { name: /^숨김: / })).toBeInTheDocument();
    const second = within(items[1]);
    expect(second.getByText("숨김", { selector: "span" })).toBeInTheDocument();
    expect(
      second.getByRole("button", { name: /^숨김 해제: / }),
    ).toBeInTheDocument();
    // 관리자 댓글: 회원 상세 링크도, 숨김 버튼도 없음(모더레이션 대상 아님)
    const third = within(items[2]);
    expect(third.getByText("관리자")).toBeInTheDocument();
    expect(third.queryByRole("link", { name: "관리자" })).toBeNull();
    expect(third.queryByRole("button")).toBeNull();
  });
});
