// @vitest-environment node
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(process.cwd(), "scripts", "backup-db.sh");

function hasSqlite3(): boolean {
  try {
    execFileSync("sqlite3", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}
// sqlite3 CLI는 dev(macOS)·CI(ubuntu-latest)에 기본 존재. 없으면 스킵.
const run = hasSqlite3() ? test : test.skip;

let dir: string;
let db: string;
let backups: string;

function runBackup() {
  execFileSync("sh", [SCRIPT], {
    env: {
      ...process.env,
      DATABASE_FILE: db,
      BACKUP_DIR: backups,
      BACKUP_KEEP_DAYS: "14",
    },
  });
}
const gzFiles = () =>
  readdirSync(backups).filter((f) => /^prod-.*\.db\.gz$/.test(f));

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "bk-"));
  db = join(dir, "src.db");
  backups = join(dir, "backups");
  execFileSync("sqlite3", [
    db,
    "CREATE TABLE t(id INTEGER PRIMARY KEY, v TEXT); INSERT INTO t(v) VALUES ('hello'),('world');",
  ]);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("backup-db.sh", () => {
  run("백업 .db.gz 생성 + 복원 가능(integrity_check ok, 행 보존)", () => {
    runBackup();
    const files = gzFiles();
    expect(files).toHaveLength(1);

    // 복원: gunzip → 무결성·행 수 확인.
    const restored = join(dir, "restored.db");
    execFileSync("sh", [
      "-c",
      `gunzip -c '${join(backups, files[0])}' > '${restored}'`,
    ]);
    expect(
      execFileSync("sqlite3", [restored, "PRAGMA integrity_check;"])
        .toString()
        .trim(),
    ).toBe("ok");
    expect(
      execFileSync("sqlite3", [restored, "SELECT count(*) FROM t;"])
        .toString()
        .trim(),
    ).toBe("2");
  });

  run("회전: KEEP일 초과 스냅샷 삭제, 신규는 잔존", () => {
    const old = join(backups, "prod-old.db.gz");
    writeFileSync(old, "x");
    const past = new Date(Date.now() - 30 * 86400 * 1000); // 30일 전
    utimesSync(old, past, past);

    runBackup();
    expect(existsSync(old)).toBe(false); // 30 > 14일 → 삭제
    expect(gzFiles().length).toBeGreaterThanOrEqual(1); // 신규 스냅샷 존재
  });

  run(
    "회전: 자동 롤백이 남긴 실패 시점 DB(failed-deploy-*.db)도 KEEP일이 지나면 삭제",
    () => {
      const old = join(backups, "failed-deploy-20261001-000000.db");
      const fresh = join(backups, "failed-deploy-20261207-000000.db");
      writeFileSync(old, "x");
      writeFileSync(fresh, "x");
      const past = new Date(Date.now() - 30 * 86400 * 1000);
      utimesSync(old, past, past);
      runBackup();
      expect(existsSync(old)).toBe(false);
      expect(existsSync(fresh)).toBe(true);
    },
  );
});

describe("배포 전 백업(BACKUP_PREFIX·BACKUP_KEEP_COUNT)", () => {
  run(
    "이름을 따로 붙이고 최근 N개만 남김 — 하루 백업(prod-*)은 개수 제한과 무관",
    () => {
      for (let i = 0; i < 5; i++)
        writeFileSync(join(backups, `predeploy-20261201-00000${i}.db.gz`), "x");
      writeFileSync(join(backups, "prod-20261130-000000.db.gz"), "x");
      const out = execFileSync("sh", [SCRIPT], {
        env: {
          ...process.env,
          DATABASE_FILE: db,
          BACKUP_DIR: backups,
          BACKUP_PREFIX: "predeploy",
          BACKUP_KEEP_COUNT: "3",
        },
      }).toString();
      expect(out).toMatch(/^\[backup\] .*\/predeploy-\d{8}-\d{6}\.db\.gz /m);
      const pre = readdirSync(backups)
        .filter((f) => f.startsWith("predeploy-"))
        .sort();
      expect(pre).toHaveLength(3);
      expect(pre).not.toContain("predeploy-20261201-000000.db.gz"); // 가장 오래된 것부터 삭제
      expect(existsSync(join(backups, "prod-20261130-000000.db.gz"))).toBe(
        true,
      );
    },
  );

  run("이상한 이름(경로 문자 등)은 거부", () => {
    expect(() =>
      execFileSync("sh", [SCRIPT], {
        stdio: "pipe",
        env: {
          ...process.env,
          DATABASE_FILE: db,
          BACKUP_DIR: backups,
          BACKUP_PREFIX: "../x",
        },
      }),
    ).toThrow();
  });
});

describe("백업 무결성", () => {
  run(
    "SQLite가 아닌 파일이면 실패하고 반쯤 만든 백업을 남기지 않는다(배포가 깨진 백업을 믿고 진행하지 않게)",
    () => {
      const bad = join(dir, "not-sqlite.db");
      writeFileSync(bad, "this is not a database");
      const before = readdirSync(backups).length;
      expect(() =>
        execFileSync("sh", [SCRIPT], {
          stdio: "pipe",
          env: {
            ...process.env,
            DATABASE_FILE: bad,
            BACKUP_DIR: backups,
            BACKUP_PREFIX: "predeploy",
          },
        }),
      ).toThrow();
      expect(readdirSync(backups).length).toBe(before);
    },
  );
});
