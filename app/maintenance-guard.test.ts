// @vitest-environment node
// 점검 모드 가드 누락 방지: 레이아웃 가드는 페이지 렌더를 막지 못하므로(레이아웃·페이지 병렬 렌더 —
// 리다이렉트 응답에 본문이 실림) 가드 레이아웃 아래 모든 page.tsx가 직접 guardPublicAccess를 호출해야 한다.
import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import { join, relative } from "path";

const APP = join(process.cwd(), "app");

function pagesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return pagesUnder(p);
    return name === "page.tsx" ? [p] : [];
  });
}

// 레이아웃에서 guardPublicAccess를 쓰는 디렉터리 = 공개 사이트 영역
const guardedDirs = readdirSync(APP)
  .map((n) => join(APP, n))
  .filter(
    (d) =>
      statSync(d).isDirectory() &&
      (() => {
        try {
          return readFileSync(join(d, "layout.tsx"), "utf8").includes(
            "guardPublicAccess",
          );
        } catch {
          return false;
        }
      })(),
  );

const pages = guardedDirs.flatMap(pagesUnder);

describe("점검 모드 페이지 가드", () => {
  test("가드 레이아웃이 있음(전제)", () => {
    expect(guardedDirs.length).toBeGreaterThan(0);
    expect(pages.length).toBeGreaterThan(0);
  });

  test.each(pages.map((p) => [relative(APP, p), p]))(
    "%s 페이지가 직접 가드",
    (_, p) => {
      const src = readFileSync(p, "utf8");
      const body = src.slice(src.indexOf("export default"));
      expect(body).toContain("await guardPublicAccess()");
      // generateMetadata가 있으면 그 안에서도 가드(메타데이터가 리다이렉트 응답에 실리는 것 방지)
      const meta = src.indexOf("export async function generateMetadata");
      if (meta >= 0)
        expect(src.slice(meta, src.indexOf("\n}\n", meta))).toContain(
          "await guardPublicAccess()",
        );
    },
  );
});

// 점검 중 막히는 영역(피드·커뮤니티·프로필·팔로잉 등)의 데이터를 주고받는 공개 서버 액션. 페이지가 막혀도
// 서버 액션은 직접 호출할 수 있어(글 id만 알면), 예전엔 점검 중에도 댓글 전체·새 댓글·저장 목록이 나갔다.
// 계정 관리(로그인·가입·설정·알림)는 점검 중에도 열려 있어 대상이 아니다.
const GUARDED_ACTION_FILES = [
  "feed/(list)/actions.ts",
  "feed/comments/comment-actions.ts",
  "feed/bookmark-actions.ts",
  "following/actions.ts",
  "u/[id]/actions.ts",
  "u/follow-actions.ts",
  "u/mute-actions.ts",
  "account/saved/actions.ts",
  "u/block-actions.ts",
  "report/report-actions.ts",
  "account/posts/actions.ts",
];

// "export async function 이름(" 단위로 본문을 자른다(다음 export까지).
function exportedFunctions(src: string): [string, string][] {
  const re = /export async function (\w+)\(/g;
  const hits = [...src.matchAll(re)];
  return hits.map((m, i) => [
    m[1],
    src.slice(m.index, hits[i + 1]?.index ?? src.length),
  ]);
}

describe("점검 모드 서버 액션 가드", () => {
  const cases = GUARDED_ACTION_FILES.flatMap((f) =>
    exportedFunctions(readFileSync(join(APP, f), "utf8")).map(
      ([name, body]) => [`${f} ${name}`, body] as const,
    ),
  );

  test("대상 파일에 공개 액션이 있음(전제)", () => {
    expect(cases.length).toBeGreaterThan(15);
  });

  test.each(cases)("%s 가 가드", (_, body) => {
    expect(body).toContain("await guardPublicAccess()");
  });

  test("저장 목록 화면도 점검 중엔 목록을 보여 주지 않음(글 제목·요약을 보여 주는 콘텐츠 목록)", () => {
    const src = readFileSync(join(APP, "account/saved/page.tsx"), "utf8");
    expect(src.slice(src.indexOf("export default"))).toContain(
      "await isPublicBlocked()",
    );
  });
});
