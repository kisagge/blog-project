import { describe, expect, test, vi } from "vitest";
import { render } from "@testing-library/react";

const s = vi.hoisted(() => ({ session: null as null | { userId: string } }));
vi.mock("@/lib/site-config", () => ({ guardPublicAccess: vi.fn() }));
vi.mock("@/lib/dal", () => ({
  getViewerRole: vi.fn(async () => (s.session ? "member" : "anon")),
  getMemberSession: vi.fn(async () => s.session),
}));
vi.mock("@/lib/mutes", () => ({ getMutedIds: vi.fn(async () => ["muted-1"]) }));
vi.mock("@/lib/feeds", () => ({ getVisibleTopFeeds: vi.fn(async () => []) }));

import PopularPage from "@/app/feed/popular/page";
import { getVisibleTopFeeds } from "@/lib/feeds";

describe("인기 글 — 숨긴 회원 제외", () => {
  test("회원 뷰어는 숨긴 회원 id를 넘기고, 비회원은 빈 목록", async () => {
    s.session = { userId: "u1" };
    render(await PopularPage());
    expect(getVisibleTopFeeds).toHaveBeenLastCalledWith("member", 20, [
      "muted-1",
    ]);
    s.session = null;
    render(await PopularPage());
    expect(getVisibleTopFeeds).toHaveBeenLastCalledWith("anon", 20, []);
  });
});
