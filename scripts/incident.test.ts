// @vitest-environment node
// 장애 알림 스크립트를 가짜 gh(호출 기록 + 시나리오별 응답)로 실행해 열기·누적·닫기 흐름 검증.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(process.cwd(), "scripts", "incident.sh");

let dir: string;
let log: string;

// 가짜 gh: 호출마다 한 줄, 인자는 \x1f(US)로 구분해 기록. FAKE_OPEN=<번호>면 같은 키의 열린 이슈가 있는 것으로 응답.
const FAKE_GH = `#!/bin/sh
printf '%s\\037' "$@" >> "$FAKE_LOG"
printf '\\n' >> "$FAKE_LOG"
case "$1 $2" in
  "issue list") [ -n "\${FAKE_OPEN:-}" ] && echo "$FAKE_OPEN"; exit 0 ;;
  "issue create") echo "https://github.com/o/r/issues/99"; exit 0 ;;
esac
exit 0
`;

function incident(args: string[], env: Record<string, string> = {}) {
  return spawnSync("sh", [SCRIPT, ...args], {
    encoding: "utf8",
    env: {
      NODE_ENV: "test",
      PATH: `${dir}:/usr/bin:/bin`,
      FAKE_LOG: log,
      INCIDENT_ASSIGNEE: "owner",
      ...env,
    },
  });
}
// 호출마다 인자 배열.
const calls = () =>
  readFileSync(log, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => l.split("\x1f").filter(Boolean));
const find = (sub: string) => calls().filter((c) => c.join(" ").includes(sub));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "incident-"));
  log = join(dir, "calls.log");
  writeFileSync(log, "");
  writeFileSync(join(dir, "gh"), FAKE_GH);
  chmodSync(join(dir, "gh"), 0o755);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("incident.sh", () => {
  test("open: 열린 이슈가 없으면 라벨 확보 후 [장애:키] 제목으로 새 이슈(담당자 지정 → 알림)", () => {
    const r = incident(["open", "deploy", "배포 실패", "본문 내용"]);
    expect(r.status).toBe(0);
    expect(find("label create incident")).toHaveLength(1);
    const create = find("issue create")[0];
    expect(create).toEqual(
      expect.arrayContaining([
        "--title",
        "[장애:deploy] 배포 실패",
        "--label",
        "incident",
        "--assignee",
        "owner",
        "--body",
        "본문 내용",
      ]),
    );
    // 같은 키의 열린 이슈를 제목 접두사로 찾는다
    expect(find("issue list")[0].join(" ")).toContain(
      'startswith("[장애:deploy]")',
    );
  });

  test("open: 같은 키 이슈가 열려 있으면 새로 만들지 않고 댓글로 누적", () => {
    const r = incident(["open", "deploy", "배포 실패", "두 번째"], {
      FAKE_OPEN: "12",
    });
    expect(r.status).toBe(0);
    expect(find("issue create")).toHaveLength(0);
    expect(find("issue comment")[0]).toEqual(
      expect.arrayContaining(["12", "--body", "두 번째"]),
    );
  });

  test("open + INCIDENT_QUIET=1: 이미 열려 있으면 댓글도 달지 않음(반복 점검의 알림 폭주 방지)", () => {
    incident(["open", "site", "사이트 응답 없음", "x"], {
      FAKE_OPEN: "7",
      INCIDENT_QUIET: "1",
    });
    expect(find("issue comment")).toHaveLength(0);
    expect(find("issue create")).toHaveLength(0);
  });

  test("resolve: 열린 이슈가 있으면 복구 댓글 후 닫음", () => {
    const r = incident(["resolve", "deploy", "복구됨"], { FAKE_OPEN: "12" });
    expect(r.status).toBe(0);
    expect(find("issue comment")[0]).toEqual(
      expect.arrayContaining(["12", "--body", "복구됨"]),
    );
    expect(find("issue close")[0]).toEqual(expect.arrayContaining(["12"]));
  });

  test("resolve: 열린 이슈가 없으면 아무것도 하지 않음", () => {
    incident(["resolve", "deploy", "복구됨"]);
    expect(find("issue comment")).toHaveLength(0);
    expect(find("issue close")).toHaveLength(0);
  });

  test("담당자 미지정이면 --assignee 없이 생성", () => {
    incident(["open", "backup", "백업 실패", "b"], { INCIDENT_ASSIGNEE: "" });
    expect(find("issue create")[0]).not.toContain("--assignee");
  });

  test("잘못된 사용법은 gh를 부르지 않고 실패", () => {
    expect(incident(["oops"]).status).not.toBe(0);
    expect(incident(["open", "k"]).status).not.toBe(0);
    expect(calls()).toHaveLength(0);
  });
});
