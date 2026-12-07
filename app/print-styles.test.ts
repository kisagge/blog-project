// @vitest-environment node
// 인쇄용 화면 구조 가드: 인쇄 CSS와, 인쇄에서 빠져야 할 화면 요소의 print:hidden이 사라지지 않게.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("인쇄용 화면", () => {
  test("globals.css: @media print — 밝은 색 토큰, 쪽 여백, 외부 링크 주소, 코드 줄바꿈, 쪽 나눔 회피", () => {
    const css = read("app/globals.css");
    const print = css.slice(css.indexOf("@media print"));
    expect(print).toContain("--background: #ffffff");
    expect(print).toContain("@page");
    expect(print).toMatch(/a\[href\^="http"\]::after/);
    expect(print).toContain("white-space: pre-wrap");
    expect(print).toContain("break-inside: avoid");
  });

  test.each([
    ["app/layout.tsx", "<header"], // 사이트 머리말·메뉴
    ["app/feed/reading-progress-bar.tsx", ""],
    ["app/feed/back-to-top-button.tsx", ""],
    ["app/feed/toc.tsx", ""], // 목차(종이에선 링크가 무의미)
    ["app/code-copy-button.tsx", ""], // 코드 복사 버튼
    ["app/markdown-content.tsx", "섹션 링크"], // 헤딩 # 링크
    ["app/feed/[slug]/page.tsx", ""], // 공유·작성자 메뉴·이전/다음·댓글·관련 글
  ])("%s 에 print:hidden", (file) => {
    expect(read(file)).toContain("print:hidden");
  });

  test("글 상세: 인쇄 시에만 보이는 원문 주소, 테마 전환 컴포넌트", () => {
    expect(read("app/feed/feed-article.tsx")).toMatch(
      /\bhidden\b[^"]*print:block/,
    );
    expect(read("app/feed/[slug]/page.tsx")).toContain("printUrl=");
    expect(read("app/layout.tsx")).toContain("<PrintTheme");
  });
});
