// @vitest-environment node
// 서버 자동 복구 스크립트(cron 1분)를 가짜 docker로 실행: unhealthy면 로그를 남기고 재시작,
// 배포 중·최근 재시작 직후엔 건너뜀(재시작 폭주·배포 롤백과의 충돌 방지).
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(process.cwd(), "scripts", "autoheal.sh");
let dir: string;
let log: string;

// FAKE_HEALTH=healthy|unhealthy|starting|none, FAKE_NO_CONTAINER=1
const FAKE_DOCKER = `#!/bin/sh
echo "$*" >> "$FAKE_LOG"
case "$*" in
  "compose ps -q web") [ "\${FAKE_NO_CONTAINER:-0}" = 1 ] || echo cid123; exit 0 ;;
  inspect*) echo "\${FAKE_HEALTH:-healthy}"; exit 0 ;;
esac
exit 0
`;

const heal = (env: Record<string, string> = {}) =>
  spawnSync("sh", [SCRIPT], {
    encoding: "utf8",
    env: {
      NODE_ENV: "test",
      PATH: `${dir}:/usr/bin:/bin`,
      FAKE_LOG: log,
      DEPLOY_DIR: dir,
      ...env,
    },
  });
const calls = () =>
  readFileSync(log, "utf8").trim().split("\n").filter(Boolean);
const restarted = () => calls().includes("compose restart web");
const ago = (file: string, minutes: number) => {
  const t = new Date(Date.now() - minutes * 60_000);
  utimesSync(join(dir, file), t, t);
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "autoheal-"));
  log = join(dir, "calls.log");
  writeFileSync(log, "");
  writeFileSync(join(dir, "docker"), FAKE_DOCKER);
  chmodSync(join(dir, "docker"), 0o755);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("autoheal.sh", () => {
  test.each(["healthy", "starting", "none"])("%s면 아무것도 하지 않음", (h) => {
    expect(heal({ FAKE_HEALTH: h }).status).toBe(0);
    expect(restarted()).toBe(false);
  });

  test("unhealthy → 최근 로그를 남기고 재시작, 재시작 시각 기록", () => {
    const r = heal({ FAKE_HEALTH: "unhealthy" });
    expect(r.status).toBe(0);
    expect(calls()).toContain("compose logs --tail=40 web");
    expect(restarted()).toBe(true);
    expect(r.stdout).toMatch(/unhealthy → web 재시작/);
    expect(existsSync(join(dir, ".autoheal-last"))).toBe(true);
  });

  test("최근 15분 안에 재시작했으면 건너뜀(재시작 폭주 방지), 그 뒤엔 다시 재시작", () => {
    writeFileSync(join(dir, ".autoheal-last"), "");
    ago(".autoheal-last", 5);
    const r = heal({ FAKE_HEALTH: "unhealthy" });
    expect(restarted()).toBe(false);
    expect(r.stdout).toContain("최근 재시작");
    ago(".autoheal-last", 20);
    heal({ FAKE_HEALTH: "unhealthy" });
    expect(restarted()).toBe(true);
  });

  test("배포 중(잠금 파일)이면 건너뜀 — 배포의 헬스 대기·자동 롤백과 겹치지 않게, 오래된 잠금은 무시", () => {
    writeFileSync(join(dir, ".deploying"), "");
    heal({ FAKE_HEALTH: "unhealthy" });
    expect(restarted()).toBe(false);
    ago(".deploying", 40); // 배포가 비정상 종료해 남은 잠금
    heal({ FAKE_HEALTH: "unhealthy" });
    expect(restarted()).toBe(true);
  });

  test("컨테이너가 없으면 조용히 종료", () => {
    expect(heal({ FAKE_NO_CONTAINER: "1" }).status).toBe(0);
    expect(restarted()).toBe(false);
  });
});
