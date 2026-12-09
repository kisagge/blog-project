// @vitest-environment node
// 로딩 화면(loading.tsx)이 뜨면 응답이 200으로 확정돼, 그 아래 페이지에서 던진 redirect는 307이 아니라
// 화면 안 이동이 된다. 점검 모드 가드(guardPublicAccess)는 깔끔한 307이어야 하므로(docs/tech-spec 4.9),
// 로딩 화면이 있는 라우트에서 페이지가 가드를 쓰면 로딩 경계 밖인 레이아웃에도 가드가 있어야 한다.
import { describe, expect, test } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { dirname, join, relative } from "path";

const APP = join(process.cwd(), "app");

function walk(dir: string, name: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, name, out);
    else if (e === name) out.push(p);
  }
  return out;
}

// 로딩 화면 위(같은 폴더 포함)에서 app 루트 전까지의 레이아웃 중 하나라도 가드를 부르는지
function layoutGuarded(loadingDir: string): boolean {
  for (let d = loadingDir; d !== APP; d = dirname(d)) {
    const layout = join(d, "layout.tsx");
    if (
      existsSync(layout) &&
      readFileSync(layout, "utf8").includes("guardPublicAccess()")
    )
      return true;
  }
  return false;
}

describe("로딩 화면이 있는 라우트의 점검 가드", () => {
  const loadings = walk(APP, "loading.tsx").map(dirname);

  test("로딩 화면이 하나 이상 있음(검사 대상 확인)", () => {
    expect(loadings.length).toBeGreaterThan(5);
  });

  test.each(loadings.map((d) => [relative(APP, d), d]))(
    "app/%s: 페이지가 점검 가드를 쓰면 레이아웃에도 있음",
    (_, dir) => {
      const pages = walk(dir, "page.tsx");
      const usesGuard = pages.some((p) =>
        readFileSync(p, "utf8").includes("guardPublicAccess()"),
      );
      if (usesGuard) expect(layoutGuarded(dir)).toBe(true);
    },
  );
});
