import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const role = vi.hoisted(() => ({ value: "member" }));
vi.mock("@/lib/site-config", () => ({ guardPublicAccess: vi.fn() }));
vi.mock("@/lib/dal", () => ({ getViewerRole: vi.fn(async () => role.value) }));
vi.mock("@/lib/users", () => ({
  getMemberProfile: vi.fn(async (id: string) =>
    id === "star" ? { id: "star", nickname: "스타" } : null,
  ),
}));
vi.mock("@/lib/follows", () => ({
  FOLLOW_PAGE_SIZE: 30,
  listFollowers: vi.fn(async () => ({
    items: [
      { id: "f1", nickname: "팬하나", avatarUrl: null, bio: "안녕" },
      { id: "f2", nickname: "팬둘", avatarUrl: null, bio: null },
    ],
    total: 31,
    pageSize: 30,
  })),
  listFollowing: vi.fn(async () => ({ items: [], total: 0, pageSize: 30 })),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  usePathname: () => "/u/u1/followers", // 회원 안내의 로그인 링크(돌아갈 경로)
}));

import FollowersPage from "@/app/u/[id]/followers/page";
import FollowingListPage from "@/app/u/[id]/following/page";

const props = (id: string, page?: string) => ({
  params: Promise.resolve({ id }),
  searchParams: Promise.resolve(page ? { page } : {}),
});

describe("팔로워·팔로잉 목록 페이지", () => {
  test("팔로워: 제목·회원 링크(프로필로)·소개, 다음 페이지 링크", async () => {
    role.value = "member";
    render(await FollowersPage(props("star")));
    expect(
      screen.getByRole("heading", { level: 1, name: "스타 님의 팔로워 31" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "팬하나" })).toHaveAttribute(
      "href",
      "/u/f1",
    );
    expect(screen.getByText("안녕")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /다음/ })).toHaveAttribute(
      "href",
      "/u/star/followers?page=2",
    );
    expect(
      screen.getByRole("link", { name: /스타 님의 프로필/ }),
    ).toHaveAttribute("href", "/u/star");
  });

  test("팔로잉이 없으면 안내", async () => {
    render(await FollowingListPage(props("star")));
    expect(
      screen.getByText("아직 팔로우한 회원이 없습니다."),
    ).toBeInTheDocument();
  });

  test("비회원은 회원 안내, 없는 회원은 404", async () => {
    role.value = "anon";
    render(await FollowersPage(props("star")));
    expect(screen.getByText(/회원만 볼 수 있/)).toBeInTheDocument();
    role.value = "member";
    await expect(FollowersPage(props("nobody"))).rejects.toThrow("NOT_FOUND");
  });
});
