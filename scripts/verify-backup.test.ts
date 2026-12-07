// @vitest-environment node
// 백업 무결성 점검 스크립트를 실제 sqlite3·gzip으로 실행: 정상 백업은 통과(요약 출력), 손상·필수 테이블 없음·
// 실패한 마이그레이션 기록·압축 손상은 종료 1(백업 잡 실패 → [장애:backup] 이슈).
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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

const SCRIPT = join(process.cwd(), "scripts", "verify-backup.sh");
let dir: string;

const SCHEMA = `
CREATE TABLE "User" (id TEXT PRIMARY KEY);
CREATE TABLE "Feed" (id TEXT PRIMARY KEY);
CREATE TABLE "Comment" (id TEXT PRIMARY KEY);
CREATE TABLE "_prisma_migrations" (migration_name TEXT, finished_at TEXT);
INSERT INTO "User" VALUES ('u1'),('u2');
INSERT INTO "Feed" VALUES ('f1');
INSERT INTO "_prisma_migrations" VALUES ('001_init','2026-12-01'),('002_next','2026-12-02');
`;

// SQL로 DB를 만들어 gzip한 백업 경로.
function backup(sql: string, name = "prod-20261207-000000.db") {
  const db = join(dir, name);
  execFileSync("sqlite3", [db, sql]);
  execFileSync("gzip", ["-f", db]);
  return `${db}.gz`;
}
const verify = (file: string) =>
  spawnSync("sh", [SCRIPT, file], {
    encoding: "utf8",
    env: { ...process.env, GITHUB_STEP_SUMMARY: join(dir, "summary.md") },
  });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "verify-backup-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("verify-backup.sh", () => {
  run(
    "정상 백업 → 통과, 요약(마이그레이션·회원·글·댓글 수)을 로그와 작업 요약에",
    () => {
      const r = verify(backup(SCHEMA));
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("[verify-backup] ok");
      expect(r.stdout).toContain("마이그레이션 2개(최신 002_next)");
      expect(r.stdout).toContain("회원 2 · 글 1 · 댓글 0");
      expect(readFileSync(join(dir, "summary.md"), "utf8")).toContain(
        "백업 무결성",
      );
    },
  );

  run("SQLite 파일이 아니면(손상) 실패", () => {
    const raw = join(dir, "prod-bad.db");
    writeFileSync(raw, "this is not a sqlite database at all".repeat(200));
    execFileSync("gzip", ["-f", raw]);
    const r = verify(`${raw}.gz`);
    expect(r.status).not.toBe(0);
    expect(r.stdout).toContain("::error::");
  });

  run("페이지가 망가진 DB는 integrity_check로 잡음", () => {
    const db = join(dir, "prod-corrupt.db");
    execFileSync("sqlite3", [
      db,
      SCHEMA +
        "CREATE TABLE big (x TEXT); WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<2000) INSERT INTO big SELECT hex(randomblob(200)) FROM n; CREATE INDEX big_x ON big(x);",
    ]);
    // 헤더는 두고 뒤쪽 페이지 일부를 덮어써 손상
    const buf = readFileSync(db);
    buf.fill(
      0x41,
      Math.floor(buf.length * 0.6),
      Math.floor(buf.length * 0.6) + 8192,
    );
    writeFileSync(db, buf);
    execFileSync("gzip", ["-f", db]);
    const r = verify(`${db}.gz`);
    expect(r.status).not.toBe(0);
    expect(r.stdout).toContain("::error::");
  });

  run("필수 테이블이 없으면 실패", () => {
    const r = verify(
      backup(
        SCHEMA.replace('CREATE TABLE "Comment" (id TEXT PRIMARY KEY);', ""),
      ),
    );
    expect(r.status).not.toBe(0);
    expect(r.stdout).toContain("필수 테이블 없음: Comment");
  });

  run(
    "실패로 기록된 마이그레이션이 있으면 실패(이 백업으로 복원하면 앱이 뜨지 않음)",
    () => {
      const r = verify(
        backup(
          SCHEMA +
            "INSERT INTO \"_prisma_migrations\" VALUES ('003_broken', NULL);",
        ),
      );
      expect(r.status).not.toBe(0);
      expect(r.stdout).toContain("실패로 기록된 마이그레이션 1건");
    },
  );

  run("압축이 깨졌으면 실패", () => {
    const f = join(dir, "prod-trunc.db.gz");
    writeFileSync(
      f,
      readFileSync(backup(SCHEMA, "prod-ok.db")).subarray(0, 40),
    );
    const r = verify(f);
    expect(r.status).not.toBe(0);
    expect(r.stdout).toContain("압축 해제 실패");
  });

  test("파일 인자가 없으면 실패", () => {
    expect(spawnSync("sh", [SCRIPT], { encoding: "utf8" }).status).not.toBe(0);
  });
});
