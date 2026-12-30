// 글 점검(접근성·구조) — 저장을 막지 않는 경고. 렌더러와 같은 마크다운 파서로 읽어 코드 블록 안은 건너뛴다.
import { describe, expect, test } from "vitest";
import { internalFeedSlugs, lintMarkdown } from "@/lib/content-lint";

const kinds = (md: string) => lintMarkdown(md).map((i) => [i.kind, i.line]);

describe("글 점검", () => {
  test("대체 텍스트 없는 이미지(있으면 통과, 코드 안은 무시)", () => {
    expect(kinds("![](/uploads/a.png)")).toEqual([["image-alt", 1]]);
    expect(kinds("![   ](/uploads/a.png)")).toEqual([["image-alt", 1]]);
    expect(kinds("![고양이](/uploads/a.png)")).toEqual([]);
    expect(kinds("```\n![](/uploads/a.png)\n```")).toEqual([]);
    expect(kinds("`![](x)`")).toEqual([]);
  });

  test("본문 h1(글 제목이 이미 h1)", () => {
    expect(kinds("본문\n\n# 큰 제목")).toEqual([["h1", 3]]);
  });

  test("제목 단계 건너뜀(h2 다음 h4) — 글 제목(h1) 다음 첫 제목이 h3이어도", () => {
    expect(kinds("## 둘\n\n#### 넷")).toEqual([["heading-skip", 3]]);
    expect(kinds("### 셋")).toEqual([["heading-skip", 1]]);
    expect(kinds("## 둘\n\n### 셋\n\n## 둘")).toEqual([]);
    expect(lintMarkdown("## 둘\n\n#### 넷")[0].message).toContain("h2 다음 h4");
  });

  test("링크 글자가 비어 있음", () => {
    expect(kinds("[](/feed/x)")).toEqual([["link-text", 1]]);
    expect(kinds("[보러 가기](/feed/x)")).toEqual([]);
    expect(kinds("[![로고](/l.png)](/feed/x)")).toEqual([]); // 이미지 대체 텍스트가 링크 이름
  });

  test("이 사이트 글로 가는 링크의 slug(한글 인코딩 풀기·중복 제거, 태그·인기 글·바깥 링크·앵커만은 제외)", () => {
    expect(
      internalFeedSlugs(
        [
          "[a](/feed/hello)",
          "[b](/feed/hello#part)",
          "[c](/feed/%ED%95%9C%EA%B8%80?x=1)",
          "[d](/feed/tags/dev)",
          "[e](/feed/popular)",
          "[f](https://example.com/feed/other)",
          "[g](#top)",
          "```\n[h](/feed/in-code)\n```",
        ].join("\n\n"),
      ),
    ).toEqual(["hello", "한글"]);
  });
});
