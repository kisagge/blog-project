import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const viewer = vi.hoisted(() => ({ id: "me" }));
vi.mock("@/lib/site-config", () => ({ guardPublicAccess: vi.fn() }));
vi.mock("@/lib/dal", () => ({
  getViewerRole: vi.fn(async () => "member"),
  getMemberSession: vi.fn(async () => ({ userId: viewer.id })),
}));
vi.mock("@/lib/users", () => ({
  getMemberProfile: vi.fn(async (id: string) => ({
    id,
    nickname: "회원",
    bio: null,
    avatarUrl: null,
    createdAt: new Date("2026-01-01"),
    status: "approved",
  })),
}));
vi.mock("@/lib/member-posts", () => ({
  listMemberPosts: vi.fn(async () => ({ items: [], hasMore: false, total: 0 })),
}));
vi.mock("@/app/u/[id]/actions", () => ({
  loadMemberPosts: vi.fn(),
  loadMemberComments: vi.fn(),
}));
vi.mock("@/lib/comments", () => ({
  getCommentsByUser: vi.fn(async () => ({ items: [], hasMore: false })),
  MEMBER_COMMENTS_PAGE_SIZE: 20,
}));
vi.mock("@/lib/follows", () => ({
  getFollowCounts: vi.fn(async () => ({ followers: 12, following: 3 })),
  isFollowing: vi.fn(async () => false),
}));
vi.mock("@/lib/mutes", () => ({ isMuted: vi.fn(async () => false) }));
vi.mock("@/app/u/follow-button", () => ({
  default: () => <button>팔로우</button>,
}));
vi.mock("@/app/u/mute-button", () => ({
  default: () => <button>숨기기</button>,
}));
vi.mock("@/app/u/block-button", () => ({
  default: ({ initialBlocked }: { initialBlocked: boolean }) => (
    <button>{initialBlocked ? "차단 해제" : "차단"}</button>
  ),
}));
vi.mock("@/lib/blocks", () => ({ isBlocked: vi.fn(async () => false) }));
const blocksMock = async () => (await import("@/lib/blocks")).isBlocked;
vi.mock("@/app/report/report-button", () => ({
  default: ({ targetType }: { targetType: string }) => (
    <button>신고({targetType})</button>
  ),
}));

import MemberProfilePage from "@/app/u/[id]/page";

const props = (id: string) => ({ params: Promise.resolve({ id }) });

describe("회원 프로필 머리", () => {
  test("팔로워·팔로잉 수는 목록으로 가는 링크", async () => {
    viewer.id = "me";
    render(await MemberProfilePage(props("other")));
    expect(screen.getByRole("link", { name: "팔로워 12" })).toHaveAttribute(
      "href",
      "/u/other/followers",
    );
    expect(screen.getByRole("link", { name: "팔로잉 3" })).toHaveAttribute(
      "href",
      "/u/other/following",
    );
    expect(screen.queryByRole("link", { name: "프로필 수정" })).toBeNull();
  });

  test("내 프로필엔 '프로필 수정'(계정 설정으로), 팔로우·숨기기 버튼은 없음", async () => {
    viewer.id = "me";
    render(await MemberProfilePage(props("me")));
    expect(screen.getByRole("link", { name: "프로필 수정" })).toHaveAttribute(
      "href",
      "/account",
    );
    expect(screen.queryByRole("button", { name: "팔로우" })).toBeNull();
  });
});

describe("프로필 신고 버튼", () => {
  test("다른 회원 프로필엔 신고 버튼(프로필 대상), 내 프로필엔 없음", async () => {
    viewer.id = "me";
    const { unmount } = render(await MemberProfilePage(props("other")));
    expect(
      screen.getByRole("button", { name: "신고(user)" }),
    ).toBeInTheDocument();
    unmount();
    render(await MemberProfilePage(props("me")));
    expect(screen.queryByRole("button", { name: /신고/ })).toBeNull();
  });
});

describe("프로필 차단 버튼", () => {
  test("다른 회원 프로필엔 차단 버튼, 내 프로필엔 없음", async () => {
    viewer.id = "me";
    const { unmount } = render(await MemberProfilePage(props("other")));
    expect(screen.getByRole("button", { name: "차단" })).toBeInTheDocument();
    unmount();
    render(await MemberProfilePage(props("me")));
    expect(screen.queryByRole("button", { name: "차단" })).toBeNull();
  });
});

describe("차단 중엔 팔로우 버튼 없음", () => {
  test("내가 차단한 회원 프로필엔 팔로우 버튼을 보이지 않는다(차단으로 팔로우가 풀렸는데 '팔로잉'이 남던 것)", async () => {
    viewer.id = "me";
    vi.mocked(await blocksMock()).mockResolvedValueOnce(true);
    render(await MemberProfilePage(props("other")));
    expect(screen.queryByRole("button", { name: "팔로우" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "차단 해제" }),
    ).toBeInTheDocument();
  });
});
