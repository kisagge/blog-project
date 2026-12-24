// @vitest-environment node
// 운영 배포 스크립트를 가짜 docker(호출 기록 + 시나리오별 응답)로 실행해 순서·실패 처리 검증.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

const SCRIPT = join(process.cwd(), "scripts", "deploy-remote.sh");
const IMAGE = "ghcr.io/kisagge/blog-project";
const SHA = "abc123def456";

let dir: string;
let log: string;

// 가짜 docker: 호출 인자를 log에 한 줄씩 기록. 시나리오는 env로.
//  FAKE_RUNNING=1 → compose ps가 컨테이너 id 출력 / FAKE_BACKUP_FAIL=1 → 백업 exec 실패
//  FAKE_HEALTH="starting healthy" → inspect 호출마다 순서대로 헬스 상태(마지막 값 유지).
//    "none"은 healthcheck 없는 컨테이너(손으로 복사한 옛 compose.yaml), "exited"는 컨테이너 종료
//  FAKE_PROBE=ok|fail → healthcheck 없을 때 컨테이너 안 /api/health 직접 확인 결과
//  FAKE_NO_PREV=1 → 이전 컨테이너 없음(첫 배포 — 롤백 대상 없음)
//  FAKE_DB=same|restored|fail → 롤백 시 DB 확인 단계 결과(스키마 같음 / 백업으로 복원 / 실패)
const FAKE_DOCKER = `#!/bin/sh
echo "$*" >> "$FAKE_LOG"
case "$*" in
  "compose ps --status running -q web") [ "\${FAKE_RUNNING:-0}" = 1 ] && echo cid123; exit 0 ;;
  "compose ps -q web") echo cid123; exit 0 ;;
  "compose ps -aq web") [ "\${FAKE_NO_PREV:-0}" = 1 ] || echo cid123; exit 0 ;;
  "inspect --format {{.Image}} cid123") echo sha256:prev; exit 0 ;;
  "compose exec -T -e BACKUP_PREFIX=predeploy -e BACKUP_KEEP_COUNT=10 web sh scripts/backup-db.sh") [ "\${FAKE_BACKUP_FAIL:-0}" = 1 ] && exit 1; echo "[backup] /data/backups/predeploy-20261202-000000.db.gz (12K)"; exit 0 ;;
  "compose logs --no-color --timestamps web") echo "2026-12-22T00:00:00Z [retention] views=1"; exit 0 ;;
  "compose run --rm --no-deps -T --entrypoint sh web -s -- "*)
    case "\${FAKE_DB:-same}" in
      fail) exit 1 ;;
      restored) echo "[rollback] 배포 전 백업으로 DB 복원" ;;
      *) echo "[rollback] 마이그레이션 기록 같음 — DB 유지" ;;
    esac
    exit 0 ;;
  "compose -f compose.yaml.new config -q") [ "\${FAKE_CONFIG_FAIL:-0}" = 1 ] && exit 1; exit 0 ;;
  "compose exec -T web node -e"*) [ "\${FAKE_PROBE:-fail}" = ok ] && exit 0; exit 1 ;;
  inspect*)
    n=$(grep -c '^inspect --format {{.State' "$FAKE_LOG")
    set -- \${FAKE_HEALTH:-healthy}
    i=1; s=""; for x in "$@"; do s="$x"; [ "$i" -ge "$n" ] && break; i=$((i+1)); done
    case "$s" in exited) echo "exited none" ;; *) echo "running $s" ;; esac
    exit 0 ;;
esac
exit 0
`;

function deploy(env: Record<string, string>) {
  return spawnSync("sh", [SCRIPT], {
    encoding: "utf8",
    env: {
      NODE_ENV: "test",
      PATH: `${dir}:/usr/bin:/bin`,
      FAKE_LOG: log,
      FAKE_CRON: join(dir, "cron.txt"),
      DEPLOY_DIR: dir,
      DEPLOY_HEALTH_INTERVAL: "0",
      ...env,
    },
  });
}
const calls = () =>
  readFileSync(log, "utf8")
    .trim()
    .split("\n")
    .filter((l) => !l.startsWith("inspect")); // 헬스 폴링은 순서 비교에서 제외
const indexOf = (cmd: string) => calls().indexOf(cmd);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "deploy-"));
  log = join(dir, "calls.log");
  writeFileSync(log, "");
  writeFileSync(join(dir, "docker"), FAKE_DOCKER);
  chmodSync(join(dir, "docker"), 0o755);
  // 가짜 crontab: -l은 저장된 내용(없으면 실패), -는 표준입력으로 교체
  writeFileSync(
    join(dir, "crontab"),
    `#!/bin/sh
F="$FAKE_CRON"
case "$1" in
  -l) [ -f "$F" ] && cat "$F" || exit 1 ;;
  -) cat > "$F.tmp" && mv "$F.tmp" "$F" ;; # 진짜 crontab처럼 입력을 다 읽은 뒤 교체(-l과 동시에 돌아도 안전)
esac
`,
  );
  chmodSync(join(dir, "crontab"), 0o755);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("deploy-remote.sh", () => {
  test("정상: 커밋 이미지 pull → 배포 전 백업 → latest로 지정 → 기동 → 헬스 대기", () => {
    const r = deploy({
      DEPLOY_SHA: SHA,
      FAKE_RUNNING: "1",
      FAKE_HEALTH: "starting starting healthy",
    });
    expect(r.status).toBe(0);
    const pull = indexOf(`pull ${IMAGE}:${SHA}`);
    const backup = indexOf(
      "compose exec -T -e BACKUP_PREFIX=predeploy -e BACKUP_KEEP_COUNT=10 web sh scripts/backup-db.sh",
    );
    const tag = indexOf(`tag ${IMAGE}:${SHA} ${IMAGE}:latest`);
    const up = indexOf("compose up -d");
    expect([pull, backup, tag, up].every((i) => i >= 0)).toBe(true);
    expect(pull).toBeLessThan(backup);
    expect(backup).toBeLessThan(tag); // 새 이미지가 마이그레이션하기 전에 백업
    expect(tag).toBeLessThan(up);
    expect(calls()).not.toContain("compose pull"); // 레지스트리 latest를 끌어오지 않음(경합 방지)
    expect(r.stdout).toContain(`deployed ${SHA}`);
    expect(calls()).toContain("compose logs --tail=40 web"); // 마이그레이션 출력 남김
  });

  test("배포 전 백업 실패 → 배포 중단(기동하지 않음)", () => {
    const r = deploy({
      DEPLOY_SHA: SHA,
      FAKE_RUNNING: "1",
      FAKE_BACKUP_FAIL: "1",
    });
    expect(r.status).not.toBe(0);
    expect(indexOf("compose up -d")).toBe(-1);
    expect(indexOf(`tag ${IMAGE}:${SHA} ${IMAGE}:latest`)).toBe(-1);
  });

  test("컨테이너가 꺼져 있으면 백업 없이 경고 후 배포", () => {
    const r = deploy({ DEPLOY_SHA: SHA, FAKE_RUNNING: "0" });
    expect(r.status).toBe(0);
    expect(
      indexOf(
        "compose exec -T -e BACKUP_PREFIX=predeploy -e BACKUP_KEEP_COUNT=10 web sh scripts/backup-db.sh",
      ),
    ).toBe(-1);
    expect(r.stdout).toContain("::warning::");
    expect(indexOf("compose up -d")).toBeGreaterThanOrEqual(0);
  });

  test("헬스체크 unhealthy → 실패 + 최근 로그 출력", () => {
    const r = deploy({
      DEPLOY_SHA: SHA,
      FAKE_RUNNING: "1",
      FAKE_HEALTH: "starting unhealthy",
    });
    expect(r.status).not.toBe(0);
    expect(calls()).toContain("compose logs --tail=80 web");
    expect(r.stdout).toContain("::error::");
  });

  test("헬스가 끝내 healthy가 안 되면 시간 초과로 실패", () => {
    const r = deploy({
      DEPLOY_SHA: SHA,
      FAKE_RUNNING: "1",
      FAKE_HEALTH: "starting",
      DEPLOY_HEALTH_TRIES: "3",
    });
    expect(r.status).not.toBe(0);
    expect(calls()).toContain("compose logs --tail=80 web");
  });

  test("healthcheck 없는 compose(옛 서버 파일): 컨테이너 안에서 /api/health 직접 확인해 통과", () => {
    const r = deploy({
      DEPLOY_SHA: SHA,
      FAKE_RUNNING: "1",
      FAKE_HEALTH: "none",
      FAKE_PROBE: "ok",
    });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(`deployed ${SHA}`);
  });

  test("healthcheck 없고 앱이 응답하지 않으면 시간 초과로 실패", () => {
    const r = deploy({
      DEPLOY_SHA: SHA,
      FAKE_RUNNING: "1",
      FAKE_HEALTH: "none",
      FAKE_PROBE: "fail",
      DEPLOY_HEALTH_TRIES: "3",
    });
    expect(r.status).not.toBe(0);
    expect(calls()).toContain("compose logs --tail=80 web");
  });

  test("컨테이너가 종료되면 기다리지 않고 바로 실패", () => {
    const r = deploy({
      DEPLOY_SHA: SHA,
      FAKE_RUNNING: "1",
      FAKE_HEALTH: "starting exited",
      FAKE_NO_PREV: "1", // 롤백 없이 첫 대기만 본다
      DEPLOY_HEALTH_TRIES: "30",
    });
    expect(r.status).not.toBe(0);
    const inspects = readFileSync(log, "utf8")
      .split("\n")
      .filter((l) => l.startsWith("inspect --format {{.State")).length;
    expect(inspects).toBe(2);
    expect(r.stdout).toContain("exited");
  });

  describe("자동 롤백", () => {
    const BACKUP = "/data/backups/predeploy-20261202-000000.db.gz";
    const RUN_DB = `compose run --rm --no-deps -T --entrypoint sh web -s -- ${BACKUP}`;

    test("정상 배포면 롤백 단계 없음", () => {
      const r = deploy({ DEPLOY_SHA: SHA, FAKE_RUNNING: "1" });
      expect(r.status).toBe(0);
      expect(indexOf("compose stop web")).toBe(-1);
      expect(indexOf(`tag sha256:prev ${IMAGE}:latest`)).toBe(-1);
    });

    test("새 버전 헬스 실패 → 중지 → 이전 이미지를 latest로 → 배포 전 백업 기준 DB 확인 → 재기동, 성공해도 실패로 보고", () => {
      const r = deploy({
        DEPLOY_SHA: SHA,
        FAKE_RUNNING: "1",
        FAKE_HEALTH: "starting unhealthy healthy",
      });
      expect(r.status).not.toBe(0); // 롤백됐어도 배포는 실패 — 알림이 가도록
      const stop = indexOf("compose stop web");
      const tagPrev = indexOf(`tag sha256:prev ${IMAGE}:latest`);
      const db = indexOf(RUN_DB);
      const ups = calls()
        .map((c, i) => (c === "compose up -d" ? i : -1))
        .filter((i) => i >= 0);
      expect(ups).toHaveLength(2);
      expect(ups[0]).toBeLessThan(stop);
      expect(stop).toBeLessThan(tagPrev);
      expect(tagPrev).toBeLessThan(db); // DB 확인은 이전 이미지(sqlite3 포함)로
      expect(db).toBeLessThan(ups[1]);
      expect(r.stdout).toContain("이전 버전으로 롤백했습니다");
      expect(r.stdout).toContain("마이그레이션 기록 같음");
    });

    test("이전 컨테이너는 배포 전에 기록(새 이미지로 바뀌기 전 값)", () => {
      deploy({
        DEPLOY_SHA: SHA,
        FAKE_RUNNING: "1",
        FAKE_HEALTH: "unhealthy healthy",
      });
      const raw = readFileSync(log, "utf8").trim().split("\n"); // inspect 포함 전체 호출
      const prev = raw.indexOf("inspect --format {{.Image}} cid123");
      expect(prev).toBeGreaterThanOrEqual(0);
      expect(prev).toBeLessThan(raw.indexOf(`pull ${IMAGE}:${SHA}`));
    });

    test("롤백한 이전 버전도 헬스 실패 → 롤백 실패로 보고 + 로그", () => {
      const r = deploy({
        DEPLOY_SHA: SHA,
        FAKE_RUNNING: "1",
        FAKE_HEALTH: "unhealthy",
      });
      expect(r.status).not.toBe(0);
      expect(r.stdout).toContain("롤백도 실패");
      expect(
        calls().filter((c) => c === "compose logs --tail=80 web").length,
      ).toBe(2);
    });

    test("DB 확인·복원 단계가 실패해도 이전 버전 기동은 시도하고 수동 조치 안내", () => {
      const r = deploy({
        DEPLOY_SHA: SHA,
        FAKE_RUNNING: "1",
        FAKE_HEALTH: "unhealthy healthy",
        FAKE_DB: "fail",
      });
      expect(r.status).not.toBe(0);
      expect(r.stdout).toContain("DB 확인·복원 실패");
      expect(calls().filter((c) => c === "compose up -d").length).toBe(2);
    });

    test("배포 전 백업이 없으면(컨테이너 꺼져 있었음) 이미지만 되돌림", () => {
      const r = deploy({
        DEPLOY_SHA: SHA,
        FAKE_RUNNING: "0",
        FAKE_HEALTH: "unhealthy healthy",
      });
      expect(r.status).not.toBe(0);
      expect(indexOf(`tag sha256:prev ${IMAGE}:latest`)).toBeGreaterThan(-1);
      expect(calls().some((c) => c.startsWith("compose run"))).toBe(false);
      expect(r.stdout).toContain("배포 전 백업이 없어 DB는 확인하지 않음");
    });

    test("이전 컨테이너가 없으면(첫 배포) 롤백 없이 실패", () => {
      const r = deploy({
        DEPLOY_SHA: SHA,
        FAKE_RUNNING: "0",
        FAKE_NO_PREV: "1",
        FAKE_HEALTH: "unhealthy",
      });
      expect(r.status).not.toBe(0);
      expect(indexOf("compose stop web")).toBe(-1);
      expect(r.stdout).toContain("이전 이미지가 없어 롤백할 수 없습니다");
    });
  });

  describe("compose.yaml 동기화(DEPLOY_COMPOSE_B64)", () => {
    const OLD = "services:\n  web:\n    image: x:latest\n";
    const NEW = OLD + "    logging:\n      driver: json-file\n";
    const b64 = (t: string) => Buffer.from(t).toString("base64");
    const compose = () => readFileSync(join(dir, "compose.yaml"), "utf8");
    const backups = () =>
      readdirSync(dir).filter((f) => f.startsWith("compose.yaml.bak-"));

    test("내용이 다르면 기존 파일 백업 + diff 출력 후 교체, 그다음 배포", () => {
      writeFileSync(join(dir, "compose.yaml"), OLD);
      const r = deploy({
        DEPLOY_SHA: SHA,
        FAKE_RUNNING: "1",
        DEPLOY_COMPOSE_B64: b64(NEW),
      });
      expect(r.status).toBe(0);
      expect(compose()).toBe(NEW);
      expect(backups()).toHaveLength(1);
      expect(readFileSync(join(dir, backups()[0]), "utf8")).toBe(OLD);
      expect(r.stdout).toContain("+    logging:");
      expect(existsSync(join(dir, "compose.yaml.new"))).toBe(false);
      // 검증이 pull·백업보다 먼저
      expect(indexOf("compose -f compose.yaml.new config -q")).toBeLessThan(
        indexOf(`pull ${IMAGE}:${SHA}`),
      );
    });

    test("같으면 백업·교체 없이 배포", () => {
      writeFileSync(join(dir, "compose.yaml"), NEW);
      const r = deploy({
        DEPLOY_SHA: SHA,
        FAKE_RUNNING: "1",
        DEPLOY_COMPOSE_B64: b64(NEW),
      });
      expect(r.status).toBe(0);
      expect(backups()).toHaveLength(0);
      expect(r.stdout).toContain("compose.yaml 변경 없음");
    });

    test("새 compose가 유효하지 않으면 아무것도 바꾸지 않고 중단", () => {
      writeFileSync(join(dir, "compose.yaml"), OLD);
      const r = deploy({
        DEPLOY_SHA: SHA,
        FAKE_RUNNING: "1",
        FAKE_CONFIG_FAIL: "1",
        DEPLOY_COMPOSE_B64: b64("broken: [\n"),
      });
      expect(r.status).not.toBe(0);
      expect(compose()).toBe(OLD);
      expect(backups()).toHaveLength(0);
      expect(indexOf(`pull ${IMAGE}:${SHA}`)).toBe(-1);
      expect(existsSync(join(dir, "compose.yaml.new"))).toBe(false);
    });

    test("DEPLOY_COMPOSE_B64가 없으면 서버 파일 그대로(수동 실행 호환)", () => {
      writeFileSync(join(dir, "compose.yaml"), OLD);
      const r = deploy({ DEPLOY_SHA: SHA, FAKE_RUNNING: "1" });
      expect(r.status).toBe(0);
      expect(compose()).toBe(OLD);
    });
  });

  test("DEPLOY_SHA 없으면 docker를 건드리기 전에 실패", () => {
    const r = deploy({});
    expect(r.status).not.toBe(0);
    expect(readFileSync(log, "utf8")).toBe("");
  });
});

describe("자동 복구(autoheal) 설치·배포 잠금", () => {
  const AUTOHEAL = "#!/bin/sh\necho heal\n";
  const b64 = (t: string) => Buffer.from(t).toString("base64");
  const cron = () =>
    existsSync(join(dir, "cron.txt"))
      ? readFileSync(join(dir, "cron.txt"), "utf8")
      : "";

  test("DEPLOY_AUTOHEAL_B64를 받으면 스크립트를 두고 1분 cron을 한 번만 등록(기존 항목 보존)", () => {
    writeFileSync(join(dir, "cron.txt"), "0 3 * * * echo other\n");
    const r = deploy({
      DEPLOY_SHA: SHA,
      FAKE_RUNNING: "1",
      DEPLOY_AUTOHEAL_B64: b64(AUTOHEAL),
    });
    expect(r.status).toBe(0);
    expect(readFileSync(join(dir, "autoheal.sh"), "utf8")).toBe(AUTOHEAL);
    deploy({
      DEPLOY_SHA: SHA,
      FAKE_RUNNING: "1",
      DEPLOY_AUTOHEAL_B64: b64(AUTOHEAL),
    });
    const lines = cron().trim().split("\n");
    expect(lines).toContain("0 3 * * * echo other");
    expect(lines.filter((l) => l.includes("autoheal.sh"))).toHaveLength(1);
    expect(lines.find((l) => l.includes("autoheal.sh"))).toMatch(
      new RegExp(
        `^\\* \\* \\* \\* \\* DEPLOY_DIR=${dir} sh ${dir}/autoheal.sh >> ${dir}/autoheal.log 2>&1$`,
      ),
    );
  });

  test("DEPLOY_DOWNPAGE_B64를 받으면 nginx 안내 페이지를 앱 디렉터리에 둠(없으면 그대로)", () => {
    const page = "<!doctype html><title>점검</title>";
    expect(
      deploy({
        DEPLOY_SHA: SHA,
        FAKE_RUNNING: "1",
        DEPLOY_DOWNPAGE_B64: b64(page),
      }).status,
    ).toBe(0);
    expect(readFileSync(join(dir, "nginx-down.html"), "utf8")).toBe(page);
    deploy({ DEPLOY_SHA: SHA, FAKE_RUNNING: "1" }); // 값이 없으면(수동 실행) 기존 파일 유지
    expect(readFileSync(join(dir, "nginx-down.html"), "utf8")).toBe(page);
  });

  test("배포 중엔 잠금 파일(.deploying) — 성공·실패 모두 끝나면 지움", () => {
    // 배포 도중 잠금이 있는지: 가짜 docker가 'compose up -d' 때 잠금 존재 여부를 기록
    writeFileSync(
      join(dir, "docker"),
      readFileSync(join(dir, "docker"), "utf8").replace(
        'echo "$*" >> "$FAKE_LOG"',
        'echo "$*" >> "$FAKE_LOG"; [ "$*" = "compose up -d" ] && [ -f "$DEPLOY_DIR/.deploying" ] && echo LOCKED >> "$FAKE_LOG"',
      ),
    );
    expect(deploy({ DEPLOY_SHA: SHA, FAKE_RUNNING: "1" }).status).toBe(0);
    expect(readFileSync(log, "utf8")).toContain("LOCKED");
    expect(existsSync(join(dir, ".deploying"))).toBe(false);
    const fail = deploy({
      DEPLOY_SHA: SHA,
      FAKE_RUNNING: "1",
      FAKE_HEALTH: "unhealthy",
    });
    expect(fail.status).not.toBe(0);
    expect(existsSync(join(dir, ".deploying"))).toBe(false);
  });
});

describe("배포 때 이전 컨테이너 로그 보관(재생성되면 docker 로그가 함께 지워져서)", () => {
  const saved = () =>
    existsSync(join(dir, "logs"))
      ? readdirSync(join(dir, "logs")).filter((f) =>
          /^web-.*\.log\.gz$/.test(f),
        )
      : [];

  test("새 컨테이너를 띄우기 전에 지금 로그를 logs/web-<시각>.log.gz로 남기고, 오래된 것은 개수 제한으로 지움", () => {
    mkdirSync(join(dir, "logs"));
    for (let i = 0; i < 25; i++)
      writeFileSync(
        join(
          dir,
          "logs",
          `web-20261101-0000${String(i).padStart(2, "0")}-deploy.log.gz`,
        ),
        "x",
      );
    const r = deploy({
      DEPLOY_SHA: SHA,
      FAKE_RUNNING: "1",
      FAKE_HEALTH: "healthy",
    });
    expect(r.status).toBe(0);
    expect(indexOf("compose logs --no-color --timestamps web")).toBeLessThan(
      indexOf("compose up -d"),
    );
    const files = saved();
    expect(files).toHaveLength(20); // DEPLOY_LOG_KEEP 기본 20
    const newest = files.sort().at(-1)!;
    expect(newest).not.toMatch(/^web-20261101/);
    expect(
      gunzipSync(readFileSync(join(dir, "logs", newest))).toString(),
    ).toContain("[retention] views=1");
  });

  test("첫 배포(이전 컨테이너 없음)는 남길 로그가 없음", () => {
    deploy({ DEPLOY_SHA: SHA, FAKE_NO_PREV: "1", FAKE_HEALTH: "healthy" });
    expect(indexOf("compose logs --no-color --timestamps web")).toBe(-1);
  });

  test("롤백할 때도 실패한 새 컨테이너의 로그를 먼저 남긴다", () => {
    const r = deploy({
      DEPLOY_SHA: SHA,
      FAKE_RUNNING: "1",
      FAKE_HEALTH: "unhealthy",
    });
    expect(r.status).not.toBe(0);
    expect(saved().some((f) => f.endsWith("-failed.log.gz"))).toBe(true);
  });
});

describe("서버에 쌓이는 파일 정리", () => {
  test("자동 복구 로그는 최근 2000줄만, compose.yaml 백업은 최근 5개만", () => {
    writeFileSync(
      join(dir, "autoheal.log"),
      Array.from({ length: 3000 }, (_, i) => `줄 ${i}`).join("\n") + "\n",
    );
    for (let i = 0; i < 8; i++)
      writeFileSync(join(dir, `compose.yaml.bak-20261201-00000${i}`), "x");
    const r = deploy({
      DEPLOY_SHA: SHA,
      FAKE_RUNNING: "1",
      FAKE_HEALTH: "healthy",
    });
    expect(r.status).toBe(0);
    const log = readFileSync(join(dir, "autoheal.log"), "utf8")
      .trim()
      .split("\n");
    expect(log).toHaveLength(2000);
    expect(log.at(-1)).toBe("줄 2999");
    const baks = readdirSync(dir)
      .filter((f) => f.startsWith("compose.yaml.bak-"))
      .sort();
    expect(baks).toHaveLength(5);
    expect(baks[0]).toBe("compose.yaml.bak-20261201-000003");
  });
});
