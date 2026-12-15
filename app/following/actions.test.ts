import { describe, expect, test, vi } from "vitest";

const session = vi.hoisted(() => ({
  value: null as null | { userId: string },
}));
vi.mock("@/lib/site-config", () => ({ guardPublicAccess: vi.fn() }));
vi.mock("@/lib/dal", () => ({
  getMemberSession: vi.fn(async () => session.value),
}));
vi.mock("@/lib/follows", () => ({
  FOLLOWING_PAGE_SIZE: 20,
  getFollowingFeed: vi.fn(async () => ({ items: [], hasMore: false })),
}));

import { loadFollowingFeeds } from "@/app/following/actions";
import { getFollowingFeed } from "@/lib/follows";

describe("loadFollowingFeeds(팔로잉 더보기)", () => {
  test("비회원은 빈 결과", async () => {
    session.value = null;
    expect(await loadFollowingFeeds(20)).toEqual({ items: [], hasMore: false });
    expect(getFollowingFeed).not.toHaveBeenCalled();
  });

  test("회원은 다음 페이지(위치 값은 범위 안으로)", async () => {
    session.value = { userId: "u1" };
    await loadFollowingFeeds(20);
    expect(getFollowingFeed).toHaveBeenLastCalledWith("u1", "member", 20, 20);
    await loadFollowingFeeds(-5);
    expect(getFollowingFeed).toHaveBeenLastCalledWith("u1", "member", 0, 20);
  });
});
