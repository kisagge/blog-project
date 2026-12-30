// @vitest-environment node
import { describe, expect, test, vi } from "vitest";

vi.mock("@/lib/dal", () => ({ verifySession: vi.fn() }));
vi.mock("@/lib/feeds", () => ({
  findFeedLinkProblems: vi.fn(async () => [
    { slug: "gone", problem: "missing" },
  ]),
}));

import { checkFeedLinksAction } from "@/app/admin/content-lint-action";
import { verifySession } from "@/lib/dal";
import { findFeedLinkProblems } from "@/lib/feeds";

describe("글 링크 점검 액션(관리자)", () => {
  test("관리자 확인 뒤 점검, 문자열만·최대 50개", async () => {
    expect(await checkFeedLinksAction(["gone", "ok"])).toEqual([
      { slug: "gone", problem: "missing" },
    ]);
    expect(verifySession).toHaveBeenCalled();
    await checkFeedLinksAction([
      ...Array.from({ length: 60 }, (_, i) => `s${i}`),
      1 as unknown as string,
    ]);
    expect(vi.mocked(findFeedLinkProblems).mock.lastCall?.[0]).toHaveLength(50);
  });
});
