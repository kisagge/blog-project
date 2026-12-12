import { describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({
  feed: null as null | { slug: string },
  alias: null as string | null,
  search: "" as string | null,
}));
vi.mock("@/lib/site-config", () => ({ guardPublicAccess: vi.fn() }));
vi.mock("@/lib/feeds", () => ({
  getFeedBySlug: vi.fn(async () => state.feed),
}));
vi.mock("@/lib/feed-slugs", () => ({
  resolveSlugAlias: vi.fn(async () => state.alias),
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(
    async () =>
      new Headers(state.search === null ? {} : { "x-search": state.search }),
  ),
}));
vi.mock("next/navigation", () => ({
  permanentRedirect: vi.fn((url: string) => {
    throw Object.assign(new Error("REDIRECT"), { url });
  }),
}));

import FeedSlugLayout from "@/app/feed/[slug]/layout";

const run = (slug: string) =>
  FeedSlugLayout({ children: "본문", params: Promise.resolve({ slug }) });

describe("글 상세 레이아웃 — 옛 주소", () => {
  test("옛 주소면 새 주소로 영구 이동(308), 댓글 링크·정렬 쿼리는 유지하고 그 밖의 값은 버림", async () => {
    state.feed = null;
    state.alias = "new-slug";
    state.search = "?c=abc&sort=newest&evil=%3Cx%3E";
    await expect(run("old")).rejects.toMatchObject({
      url: "/feed/new-slug?c=abc&sort=newest",
    });
    state.search = null;
    await expect(run("old")).rejects.toMatchObject({ url: "/feed/new-slug" });
  });

  test("지금 주소인 글·모르는 주소는 그대로(404는 페이지가 판단)", async () => {
    state.feed = { slug: "real" };
    expect(await run("real")).toBe("본문");
    state.feed = null;
    state.alias = null;
    expect(await run("nope")).toBe("본문");
  });
});
