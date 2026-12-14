// 공개 무한 스크롤·검색 액션(loadFeeds)의 입력 검증 — 누구나 부를 수 있는 서버 액션.
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/site-config", () => ({ guardPublicAccess: vi.fn() }));
const who = vi.hoisted(() => ({ session: null as null | { userId: string } }));
vi.mock("@/lib/dal", () => ({
  getViewerRole: vi.fn(async () => (who.session ? "member" : "anon")),
  getMemberSession: vi.fn(async () => who.session),
}));
vi.mock("@/lib/mutes", () => ({ getMutedIds: vi.fn(async () => ["muted-1"]) }));
vi.mock("@/lib/feeds", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/feeds")>()), // 상한·safeSkip은 실제 값
  searchFeeds: vi.fn(async () => ({ items: [], hasMore: false })),
}));

import { loadFeeds } from "@/app/feed/(list)/actions";
import { searchFeeds } from "@/lib/feeds";

const search = vi.mocked(searchFeeds);
beforeEach(() => search.mockClear());

describe("loadFeeds 입력 검증", () => {
  test("정상 입력은 그대로 검색", async () => {
    await loadFeeds("검색어", 10, "member", "react", "popular");
    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({
        q: "검색어",
        skip: 10,
        author: "member",
        tag: "react",
        sort: "popular",
      }),
    );
  });

  test.each([
    ["알 수 없는 작성자 범위", ["", 0, "everyone"]],
    ["알 수 없는 정렬", ["", 0, undefined, undefined, "random"]],
    ["문자열이 아닌 검색어", [{ $gt: "" }, 0]],
    ["너무 긴 태그", ["", 0, undefined, "t".repeat(200)]],
  ])("%s → 검색하지 않고 빈 결과", async (_, args) => {
    expect(
      await (loadFeeds as (...a: unknown[]) => Promise<unknown>)(...args),
    ).toEqual({
      items: [],
      hasMore: false,
    });
    expect(search).not.toHaveBeenCalled();
  });

  test("긴 검색어·이상한 skip은 거부 대신 범위 안으로(검색창 입력이 길어도 동작)", async () => {
    await loadFeeds("가".repeat(5000), -3);
    const arg = search.mock.calls[0][0];
    expect(arg.q!.length).toBeLessThanOrEqual(100);
    expect(arg.skip).toBe(0);
  });
});

describe("loadFeeds 숨긴 회원 제외", () => {
  test("회원 뷰어면 범위 없는 사이트 검색(블로그+커뮤니티)에서도 숨긴 회원 글 제외, 관리자 글 목록은 조회 생략", async () => {
    who.session = { userId: "u1" };
    await loadFeeds("검색", 0);
    expect(search.mock.calls.at(-1)?.[0].excludeAuthorIds).toEqual(["muted-1"]);
    await loadFeeds("", 0, "admin");
    expect(search.mock.calls.at(-1)?.[0].excludeAuthorIds).toBeUndefined();
    who.session = null;
  });
});
