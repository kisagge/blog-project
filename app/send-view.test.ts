import { afterEach, describe, expect, test, vi } from "vitest";
import { sendSiteVisitOncePerDay } from "./send-view";

const setReferrer = (v: string) =>
  Object.defineProperty(document, "referrer", { value: v, configurable: true });

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("사이트 방문 전송 — 출처는 도메인만", () => {
  test("다른 사이트에서 왔으면 그 도메인만(검색어 등 주소 나머지는 보내지 않음)", () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    setReferrer("https://www.google.com/search?q=%EB%B9%84%EB%B0%80");
    sendSiteVisitOncePerDay();
    const body = JSON.parse(
      (fetch.mock.calls[0] as unknown as [string, RequestInit])[1]
        .body as string,
    );
    expect(body).toEqual({ type: "site", ref: "www.google.com" });
  });

  test("같은 사이트·없음이면 출처 없이", () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    setReferrer(`${location.origin}/feed`);
    sendSiteVisitOncePerDay();
    localStorage.clear();
    setReferrer("");
    sendSiteVisitOncePerDay();
    for (const c of fetch.mock.calls as unknown as [string, RequestInit][])
      expect(JSON.parse(c[1].body as string)).toEqual({ type: "site" });
  });
});
