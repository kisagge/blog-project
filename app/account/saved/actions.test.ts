import { describe, expect, test, vi } from "vitest";

vi.mock("@/lib/site-config", () => ({ guardPublicAccess: vi.fn() }));
vi.mock("@/lib/dal", () => ({
  getSession: vi.fn(async () => ({ role: "member", userId: "u1" })),
}));
vi.mock("@/lib/bookmarks", () => ({
  listSavedFeeds: vi.fn(async () => ({ items: [], hasMore: false })),
}));

import { loadSavedFeeds } from "@/app/account/saved/actions";
import { listSavedFeeds } from "@/lib/bookmarks";

describe("loadSavedFeeds 입력", () => {
  test.each([-1, Number.NaN, 1.5, "10" as unknown as number])(
    "이상한 skip(%s)은 오류 대신 처음부터",
    async (skip) => {
      await loadSavedFeeds(skip);
      expect(vi.mocked(listSavedFeeds)).toHaveBeenLastCalledWith("u1", {
        skip: 0,
      });
    },
  );
});
