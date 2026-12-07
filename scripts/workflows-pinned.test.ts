// @vitest-environment node
// 공급망 가드: 워크플로의 외부 액션은 태그(움직일 수 있음)가 아니라 커밋 SHA로 고정하고, 사람이 읽을
// 정확한 버전을 주석으로 남긴다(Dependabot github-actions가 SHA·주석을 함께 올린다).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

const DIR = join(process.cwd(), ".github", "workflows");
const files = readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f));

describe("워크플로 액션 SHA 고정", () => {
  test("워크플로가 있다", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  test.each(files)("%s: 모든 uses가 40자 커밋 SHA + 버전 주석", (f) => {
    const uses = readFileSync(join(DIR, f), "utf8")
      .split("\n")
      .filter((l) => /^\s*-?\s*uses:\s/.test(l))
      .map((l) => l.replace(/^\s*-?\s*uses:\s*/, "").trim());
    const unpinned = uses.filter(
      (u) =>
        !u.startsWith("./") &&
        !/^[\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(u),
    );
    expect(unpinned).toEqual([]);
  });
});
