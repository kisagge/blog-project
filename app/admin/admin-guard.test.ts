// @vitest-environment node
// 관리자 페이지 가드 누락 방지: admin 레이아웃의 verifySession은 페이지 렌더를 막지 못한다(레이아웃·페이지 병렬
// 렌더 — 리다이렉트 응답 본문에 페이지 데이터가 실림). proxy는 토큰 서명·역할만 봐서, 무효가 된 관리자 토큰
// (다른 기기 로그아웃·비밀번호 교체 이후)으로 /admin/members를 요청하면 리다이렉트 응답에 회원 이메일이 실렸다(재현).
// → 모든 관리자 page.tsx가 데이터를 읽기 전에 직접 verifySession을 호출해야 한다.
import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import { join, relative } from "path";

const ADMIN = join(process.cwd(), "app", "admin");

function pagesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return pagesUnder(p);
    return name === "page.tsx" ? [p] : [];
  });
}

// 함수 본문에서 처음 나오는 await가 verifySession이어야 한다(그 전에 데이터를 읽으면 이미 늦음).
function firstAwait(src: string, from: number): string {
  const m = /await\s+([\w.]+)/.exec(src.slice(from));
  return m ? m[1] : "";
}

const pages = pagesUnder(ADMIN);

describe("관리자 페이지 가드", () => {
  test("관리자 페이지가 있음(전제)", () => {
    expect(pages.length).toBeGreaterThan(10);
  });

  test.each(pages.map((p) => [relative(ADMIN, p), p]))(
    "%s: 데이터를 읽기 전에 verifySession",
    (_, p) => {
      const src = readFileSync(p, "utf8");
      const body = src.indexOf("export default");
      expect(firstAwait(src, body)).toBe("verifySession");
      const meta = src.indexOf("export async function generateMetadata");
      if (meta >= 0) expect(firstAwait(src, meta)).toBe("verifySession");
    },
  );
});

describe("식단 페이지 가드(관리자 개인용, /diet)", () => {
  const DIET = join(process.cwd(), "app", "diet");
  const dietPages = pagesUnder(DIET);
  test("식단 페이지가 있음(전제)", () => {
    expect(dietPages.length).toBeGreaterThanOrEqual(2);
  });
  test.each(dietPages.map((p) => [relative(DIET, p), p]))(
    "%s: 데이터를 읽기 전에 verifySession",
    (_, p) => {
      const src = readFileSync(p, "utf8");
      expect(firstAwait(src, src.indexOf("export default"))).toBe(
        "verifySession",
      );
    },
  );
});
