import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const st = vi.hoisted(() => ({ blocked: false }));
vi.mock("@/lib/dal", () => ({
  getSession: vi.fn(async () => ({ role: "member", userId: "u1" })),
}));
vi.mock("@/lib/site-config", () => ({
  isPublicBlocked: vi.fn(async () => st.blocked),
}));
const list = vi.hoisted(() =>
  vi.fn(async () => ({ items: [], hasMore: false })),
);
vi.mock("@/lib/bookmarks", () => ({ listSavedFeeds: list }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  usePathname: () => "/account/saved",
}));
vi.mock("./saved-feed-list", () => ({ default: () => <p>저장 목록</p> }));

import SavedPage from "@/app/account/saved/page";

describe("저장한 글 화면", () => {
  test("점검 중엔 목록을 읽지 않고 안내만(계정 화면은 열려 있음)", async () => {
    st.blocked = true;
    render(await SavedPage());
    expect(
      screen.getByText(/사이트 점검 중에는 저장한 글을 볼 수 없습니다/),
    ).toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
  });

  test("평소엔 목록", async () => {
    st.blocked = false;
    render(await SavedPage());
    expect(screen.getByText("저장 목록")).toBeInTheDocument();
    expect(list).toHaveBeenCalledWith("u1");
  });
});
