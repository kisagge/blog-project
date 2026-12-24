// @vitest-environment node
// 롤백 DB 단계(deploy-remote.sh 안 ROLLBACK_DB 블록 — 서버엔 그 스크립트만 전달되므로 인라인)를
// 실제 sqlite3로 실행: 마이그레이션 기록이 배포 전 백업과 같으면 DB 유지, 다르면 현재 DB를 보존하고 백업으로 복원.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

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

// deploy-remote.sh에서 롤백 DB 블록만 꺼낸다.
const DEPLOY = readFileSync(
  join(process.cwd(), "scripts", "deploy-remote.sh"),
  "utf8",
);
const BLOCK = DEPLOY.match(/<<'ROLLBACK_DB'\n([\s\S]*?)\nROLLBACK_DB\n/)?.[1];

let dir: string;
let db: string;
let backups: string;

const sql = (file: string, q: string) =>
  execFileSync("sqlite3", [file, q], { encoding: "utf8" }).trim();

function makeDb(file: string, migrations: [string, boolean][], rows: string[]) {
  const ins = migrations
    .map(
      ([name, ok]) =>
        `INSERT INTO _prisma_migrations VALUES ('${name}', ${ok ? "'2026-12-01'" : "NULL"});`,
    )
    .join("");
  const data = rows.map((r) => `INSERT INTO t VALUES ('${r}');`).join("");
  sql(
    file,
    `PRAGMA journal_mode=WAL; CREATE TABLE _prisma_migrations (migration_name TEXT, finished_at TEXT); CREATE TABLE t (x TEXT); ${ins}${data}`,
  );
}

// 배포 전 백업(gz)을 만들고 경로를 돌려준다.
function makeBackup(migrations: [string, boolean][], rows: string[]) {
  const raw = join(backups, "prod-20261202-000000.db");
  makeDb(raw, migrations, rows);
  sql(raw, "PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE;");
  execFileSync("gzip", ["-f", raw]);
  return `${raw}.gz`;
}

function rollbackDb(backup: string) {
  writeFileSync(join(dir, "rollback-db.sh"), BLOCK!);
  return spawnSync("sh", [join(dir, "rollback-db.sh"), backup], {
    encoding: "utf8",
    env: { ...process.env, DATABASE_FILE: db, BACKUP_DIR: backups },
  });
}

const OLD: [string, boolean][] = [["001_init", true]];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rollback-db-"));
  db = join(dir, "prod.db");
  backups = join(dir, "backups");
  execFileSync("mkdir", ["-p", backups]);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("롤백 DB 단계", () => {
  test("deploy-remote.sh에 블록이 있다", () => {
    expect(BLOCK).toBeTruthy();
  });

  run(
    "마이그레이션 기록이 같으면 DB를 그대로 둔다(배포 이후 쓴 데이터 유지)",
    () => {
      const backup = makeBackup(OLD, ["a"]);
      makeDb(db, OLD, ["a", "after-deploy"]);
      const r = rollbackDb(backup);
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("DB 유지");
      expect(sql(db, "SELECT group_concat(x) FROM t")).toBe("a,after-deploy");
      expect(
        readdirSync(backups).some((f) => f.startsWith("failed-deploy")),
      ).toBe(false);
    },
  );

  run(
    "새 마이그레이션이 적용됐으면 현재 DB를 보존하고 배포 전 백업으로 복원",
    () => {
      const backup = makeBackup(OLD, ["a"]);
      makeDb(db, [...OLD, ["002_new", true]], ["a", "after-deploy"]);
      const r = rollbackDb(backup);
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("배포 전 백업으로 DB 복원");
      expect(sql(db, "SELECT group_concat(x) FROM t")).toBe("a");
      expect(sql(db, "SELECT count(*) FROM _prisma_migrations")).toBe("1");
      // 옛 스키마의 WAL이 남으면 복원본 위에 덮어써지므로 제거돼야 함
      expect(existsSync(`${db}-wal`)).toBe(false);
      const kept = readdirSync(backups).filter((f) =>
        f.startsWith("failed-deploy-"),
      );
      expect(kept).toHaveLength(1);
      expect(kept[0]).toMatch(/\.db\.gz$/); // 압축해 둔다(실패할 때마다 DB 크기만큼 쌓이지 않게)
      const unpacked = join(backups, "failed-unpacked.db");
      writeFileSync(unpacked, gunzipSync(readFileSync(join(backups, kept[0]))));
      expect(sql(unpacked, "SELECT group_concat(x) FROM t")).toBe(
        "a,after-deploy",
      );
      expect(sql(db, "PRAGMA integrity_check")).toBe("ok");
    },
  );

  run("마이그레이션이 실패로 기록됐으면(옛 버전이 P3009로 못 뜸) 복원", () => {
    const backup = makeBackup(OLD, ["a"]);
    makeDb(db, [...OLD, ["002_new", false]], ["a"]);
    const r = rollbackDb(backup);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("배포 전 백업으로 DB 복원");
    expect(sql(db, "SELECT count(*) FROM _prisma_migrations")).toBe("1");
  });

  run("백업 파일을 못 읽으면 DB를 건드리지 않고 실패", () => {
    makeDb(db, [...OLD, ["002_new", true]], ["a"]);
    const r = rollbackDb(join(backups, "missing.db.gz"));
    expect(r.status).not.toBe(0);
    expect(sql(db, "SELECT count(*) FROM _prisma_migrations")).toBe("2");
  });
});
