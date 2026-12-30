// 글 점검(편집기 아래 경고 — 저장은 막지 않음). 이 저장소의 접근성 규칙을 글쓴이 쪽에서도 지키게 돕는다:
// 대체 텍스트 없는 이미지(렌더러는 alt가 없으면 장식 이미지로 조용히 그린다), 본문 h1(글 제목이 이미 h1),
// 제목 단계 건너뜀, 빈 링크 글자. 렌더러와 같은 마크다운 파서로 읽어 코드 블록·인라인 코드 안은 건너뛴다.
// 브라우저(편집기)에서 돌아 server-only 아님.
import { fromMarkdown } from "mdast-util-from-markdown";

export type LintIssue = {
  kind: "image-alt" | "h1" | "heading-skip" | "link-text";
  line: number;
  message: string;
};

type Node = {
  type: string;
  depth?: number;
  alt?: string | null;
  url?: string;
  value?: string;
  children?: Node[];
  position?: { start: { line: number } };
};

// 링크가 화면 읽기 프로그램에 읽힐 이름(글자 + 안에 든 이미지의 대체 텍스트)
const nameOf = (n: Node): string =>
  n.type === "text" || n.type === "inlineCode"
    ? (n.value ?? "")
    : n.type === "image"
      ? (n.alt ?? "")
      : (n.children ?? []).map(nameOf).join("");

function walk(n: Node, visit: (n: Node) => void) {
  visit(n);
  n.children?.forEach((c) => walk(c, visit));
}

export function lintMarkdown(markdown: string): LintIssue[] {
  const issues: LintIssue[] = [];
  let prevDepth = 1; // 글 제목(h1) 다음부터
  walk(fromMarkdown(markdown) as Node, (n) => {
    const line = n.position?.start.line ?? 1;
    if (n.type === "image" && !(n.alt ?? "").trim())
      issues.push({
        kind: "image-alt",
        line,
        message:
          "대체 텍스트 없는 이미지 — [ ] 안에 무엇이 보이는지 적어 주세요(꾸밈용이면 그대로 둬도 됩니다).",
      });
    if (n.type === "heading" && n.depth) {
      if (n.depth === 1)
        issues.push({
          kind: "h1",
          line,
          message:
            "본문에 # 제목 — 글 제목이 이미 가장 큰 제목이라 ##부터 쓰는 게 좋아요.",
        });
      else if (n.depth > prevDepth + 1)
        issues.push({
          kind: "heading-skip",
          line,
          message: `제목 단계를 건너뜀(h${prevDepth} 다음 h${n.depth}) — ${"#".repeat(prevDepth + 1)}로 쓰면 목차·화면 읽기 순서가 맞아요.`,
        });
      prevDepth = n.depth;
    }
    if (n.type === "link" && !nameOf(n).trim())
      issues.push({
        kind: "link-text",
        line,
        message:
          "링크 글자가 비어 있음 — 화면 읽기 프로그램이 주소만 읽어요. [ ] 안에 어디로 가는지 적어 주세요.",
      });
  });
  return issues.sort((a, b) => a.line - b.line);
}

// /feed/ 아래 글이 아닌 화면(태그·인기 글)
const NOT_POSTS = new Set(["tags", "popular"]);

// 이 사이트 글로 가는 링크의 slug(상대 주소 /feed/<slug>만 — 인코딩 풀기·중복 제거). 관리자 편집기가 없는 글·
// 게시 전 글로 가는 링크를 찾는 데 쓴다.
export function internalFeedSlugs(markdown: string): string[] {
  const out: string[] = [];
  walk(fromMarkdown(markdown) as Node, (n) => {
    if ((n.type !== "link" && n.type !== "definition") || !n.url) return;
    const m = /^\/feed\/([^/?#]+)\/?(?:[?#].*)?$/.exec(n.url);
    if (!m || NOT_POSTS.has(m[1])) return;
    let slug = m[1];
    try {
      slug = decodeURIComponent(slug);
    } catch {
      // 잘못된 인코딩은 그대로
    }
    slug = slug.normalize("NFC");
    if (!out.includes(slug)) out.push(slug);
  });
  return out;
}
