import { beforeEach, describe, expect, test, vi } from "vitest";

const st = vi.hoisted(() => ({ role: "member" }));
vi.mock("@/lib/site-config", () => ({ guardPublicAccess: vi.fn() }));
vi.mock("@/lib/dal", () => ({ getViewerRole: vi.fn(async () => st.role) }));
const list = vi.hoisted(() =>
  vi.fn(async () => ({
    items: [
      {
        id: "p1",
        slug: "s1",
        title: "t",
        viewCount: 1,
        publishedAt: new Date(),
      },
    ],
    hasMore: true,
    total: 9,
  })),
);
vi.mock("@/lib/member-posts", () => ({
  listMemberPosts: list,
  MEMBER_POSTS_PAGE_SIZE: 20,
}));

import { loadMemberPosts } from "@/app/u/[id]/actions";

beforeEach(() => list.mockClear());

describe("loadMemberPosts", () => {
  test("회원: 다음 쪽(표시에 필요한 필드만)", async () => {
    st.role = "member";
    expect(await loadMemberPosts("u9", 20)).toEqual({
      items: [{ id: "p1", slug: "s1", title: "t", viewCount: 1 }],
      hasMore: true,
    });
    expect(list).toHaveBeenCalledWith("u9", 20, 20);
  });

  test("비회원은 빈 결과(프로필이 회원 전용), 형식이 이상한 인자도 빈 결과", async () => {
    st.role = "anon";
    expect(await loadMemberPosts("u9", 0)).toEqual({
      items: [],
      hasMore: false,
    });
    st.role = "member";
    expect(await loadMemberPosts("x".repeat(500), 0)).toEqual({
      items: [],
      hasMore: false,
    });
    expect(await loadMemberPosts(123 as unknown as string, 0)).toEqual({
      items: [],
      hasMore: false,
    });
    expect(list).not.toHaveBeenCalled();
  });

  test("위치 값은 안전한 범위로", async () => {
    st.role = "member";
    await loadMemberPosts("u9", -5);
    expect(list).toHaveBeenCalledWith("u9", 0, 20);
  });
});
