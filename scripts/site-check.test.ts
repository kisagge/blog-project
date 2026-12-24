// @vitest-environment node
// 하루 1회 사이트·인증서 점검 스크립트를 가짜 curl·openssl과 가짜 incident.sh로 실행해
// 결과별 장애 이슈 열기/닫기 검증.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let dir: string;
let log: string;

// FAKE_CURL=ok|fail, FAKE_CERT=ok|expiring|none(인증서를 못 받음)
const FAKE_CURL = `#!/bin/sh
echo "curl $*" >> "$FAKE_LOG"
if [ "\${FAKE_CURL:-ok}" = ok ]; then
  if [ -n "\$FAKE_BODY" ]; then echo "\$FAKE_BODY"; else echo '{"status":"ok","db":"ok","jobs":"ok"}'; fi
  exit 0
fi
echo "curl: (22) The requested URL returned error: 503" >&2
exit 22
`;
const FAKE_OPENSSL = `#!/bin/sh
cat >/dev/null
case "$1" in
  s_client)
    [ "\${FAKE_CERT:-ok}" = none ] && exit 1
    echo "-----BEGIN CERTIFICATE-----"; echo "FAKE"; echo "-----END CERTIFICATE-----"; exit 0 ;;
  x509)
    case "$*" in
      *-enddate*) echo "notAfter=Dec 20 00:00:00 2026 GMT"; exit 0 ;;
      *-checkend*) echo "checkend $*" >> "$FAKE_LOG"; [ "\${FAKE_CERT:-ok}" = expiring ] && exit 1; exit 0 ;;
    esac ;;
esac
exit 0
`;
// 가짜 incident.sh: site-check.sh와 같은 폴더에 두어 호출 인자만 한 줄로 기록(본문 줄바꿈은 공백으로).
const FAKE_INCIDENT = `#!/bin/sh
printf 'incident' >> "$FAKE_LOG"
printf ' %s' "$@" | tr '\\n' ' ' >> "$FAKE_LOG"
printf ' quiet=%s\\n' "\${INCIDENT_QUIET:-0}" >> "$FAKE_LOG"
`;

function check(env: Record<string, string>) {
  return spawnSync("sh", [join(dir, "site-check.sh")], {
    encoding: "utf8",
    env: {
      NODE_ENV: "test",
      PATH: `${dir}/bin:/usr/bin:/bin`,
      FAKE_LOG: log,
      SITE_URL: "https://example.test",
      CHECK_INTERVAL: "0",
      ...env,
    },
  });
}
const lines = () => readFileSync(log, "utf8").split("\n").filter(Boolean);
const incidents = () => lines().filter((l) => l.startsWith("incident"));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "site-check-"));
  log = join(dir, "calls.log");
  writeFileSync(log, "");
  copyFileSync(
    join(process.cwd(), "scripts", "site-check.sh"),
    join(dir, "site-check.sh"),
  );
  writeFileSync(join(dir, "incident.sh"), FAKE_INCIDENT);
  spawnSync("mkdir", ["-p", join(dir, "bin")]);
  for (const [name, body] of [
    ["curl", FAKE_CURL],
    ["openssl", FAKE_OPENSSL],
  ]) {
    writeFileSync(join(dir, "bin", name), body);
    chmodSync(join(dir, "bin", name), 0o755);
  }
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("site-check.sh", () => {
  test("모두 정상 → site·cert 장애 이슈를 닫음(열려 있으면), 종료 0", () => {
    const r = check({});
    expect(r.status).toBe(0);
    expect(incidents()).toEqual([
      expect.stringMatching(/^incident resolve site /),
      expect.stringMatching(/^incident resolve scheduler /),
      expect.stringMatching(/^incident resolve cert /),
    ]);
    // 인증서는 남은 기간(기본 14일) 안에 만료되는지 openssl로 판정(날짜 파싱 없이)
    expect(lines().some((l) => l.includes(`-checkend ${14 * 86400}`))).toBe(
      true,
    );
  });

  test("헬스 실패는 재시도 후에도 실패할 때만 이슈(조용히 — 반복 점검마다 댓글 안 담), 종료 1", () => {
    const r = check({ FAKE_CURL: "fail", CHECK_RETRIES: "3" });
    expect(r.status).toBe(1);
    // 실제 호출만(본문에 실린 curl 오류 문구 제외): 재시도 3번 + 이슈에 실을 응답 본문 1번(-f 없이)
    const calls = lines().filter((l) => l.startsWith("curl -"));
    expect(calls).toHaveLength(4);
    expect(calls.filter((l) => l.startsWith("curl -fsS"))).toHaveLength(3);
    const site = incidents().find((l) => l.includes(" site "))!;
    expect(site).toMatch(/^incident open site 사이트 응답 없음 /);
    expect(site).toContain("https://example.test/api/health");
    expect(site).toContain("quiet=1");
  });

  test("한 번 실패 후 재시도에서 성공하면 정상 처리", () => {
    // 첫 호출만 실패하는 curl
    writeFileSync(
      join(dir, "bin", "curl"),
      `#!/bin/sh
echo "curl $*" >> "$FAKE_LOG"
n=$(grep -c '^curl' "$FAKE_LOG")
[ "$n" -ge 2 ] && exit 0
exit 22
`,
    );
    const r = check({ CHECK_RETRIES: "3" });
    expect(r.status).toBe(0);
    expect(incidents()[0]).toMatch(/^incident resolve site /);
  });

  test("인증서가 기준일 안에 만료 → cert 이슈(만료일 포함), 종료 1", () => {
    const r = check({ FAKE_CERT: "expiring", CERT_WARN_DAYS: "20" });
    expect(r.status).toBe(1);
    expect(lines().some((l) => l.includes(`-checkend ${20 * 86400}`))).toBe(
      true,
    );
    const cert = incidents().find((l) => l.includes(" cert "))!;
    expect(cert).toMatch(/^incident open cert HTTPS 인증서 만료 임박 /);
    expect(cert).toContain("Dec 20 00:00:00 2026 GMT");
  });

  test("인증서를 받지 못하면 cert 이슈(확인 실패)", () => {
    const r = check({ FAKE_CERT: "none" });
    expect(r.status).toBe(1);
    expect(incidents().find((l) => l.includes(" cert "))).toMatch(
      /^incident open cert HTTPS 인증서 확인 실패 /,
    );
  });
});

describe("앱 내부 예약 작업(헬스 응답의 jobs)", () => {
  test("오래 성공하지 못한 작업이 있으면 scheduler 이슈(작업 이름 포함), 종료 1", () => {
    const r = check({
      FAKE_BODY:
        '{"status":"ok","db":"ok","jobs":"stale","staleJobs":["retention","publish-due"]}',
    });
    expect(r.status).toBe(1);
    const sch = incidents().find((l) => l.includes(" scheduler "))!;
    expect(sch).toMatch(/^incident open scheduler 예약 작업 멈춤 /);
    expect(sch).toContain("retention, publish-due");
    // 사이트 자체는 응답하므로 site 이슈는 닫는다
    expect(
      incidents().some((l) => l.startsWith("incident resolve site ")),
    ).toBe(true);
  });

  test("jobs가 없는 예전 응답이면 정상으로 본다(배포 순서와 무관하게)", () => {
    const r = check({ FAKE_BODY: '{"status":"ok","db":"ok"}' });
    expect(r.status).toBe(0);
    expect(
      incidents().some((l) => l.startsWith("incident resolve scheduler ")),
    ).toBe(true);
  });
});

describe("서버 디스크·백업 최신성(워크플로가 값을 넘겨줄 때만)", () => {
  test("디스크 사용률이 기준(85%) 이상이면 disk 이슈, 아래면 닫기", () => {
    const hi = check({
      DISK_USED_PCT: "91",
      DISK_INFO: "/dev/root 58G 53G 5G 91% /",
    });
    expect(hi.status).toBe(1);
    const disk = incidents().find((l) => l.includes(" disk "))!;
    expect(disk).toMatch(/^incident open disk 서버 디스크 부족 /);
    expect(disk).toContain("91%");
    writeFileSync(log, "");
    check({ DISK_USED_PCT: "40" });
    expect(incidents().find((l) => l.includes(" disk "))).toMatch(
      /^incident resolve disk /,
    );
  });

  test("마지막 성공 백업이 48시간보다 오래되면 backup-stale 이슈, 최근이면 닫기", () => {
    const stale = check({ BACKUP_AGE_HOURS: "60" });
    expect(stale.status).toBe(1);
    expect(incidents().find((l) => l.includes(" backup-stale "))).toMatch(
      /^incident open backup-stale DB 백업이 오래됨 .*60시간/,
    );
    writeFileSync(log, "");
    check({ BACKUP_AGE_HOURS: "20" });
    expect(incidents().find((l) => l.includes(" backup-stale "))).toMatch(
      /^incident resolve backup-stale /,
    );
  });

  test("값이 없으면 두 점검은 건너뜀(기존 사이트·인증서 점검만)", () => {
    check({});
    expect(incidents().some((l) => / (disk|backup-stale) /.test(l))).toBe(
      false,
    );
  });
});
