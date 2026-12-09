// @vitest-environment node
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "vitest";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { setupTestDb } from "@/lib/test-db";
import { makeUser } from "@/lib/test-factories";
import { PNG_1x1 } from "@/test/helpers";
import {
  hasSecret,
  jpegWithMetadata,
  pngWithMetadata,
} from "@/test/image-fixtures";
import { jpegOrientation } from "@/lib/strip-metadata";

type Mod = typeof import("@/lib/upload-sweep");
let m: Mod;
let prisma: Awaited<ReturnType<typeof setupTestDb>>["prisma"];
let cleanup: () => Promise<void>;
let dir: string;
let owner: string;

// 실제로 돈 결과(건너뜀이 아님)만 꺼냄
async function sweep() {
  const r = await m.sweepLegacyUploads(dir);
  if ("skipped" in r) throw new Error("건너뜀");
  return r;
}

const name = (n: number, ext: string) =>
  `0000000${n}-0000-0000-0000-000000000000.${ext}`;
const PAST = new Date("2026-01-02T03:04:05Z");
const plant = (file: string, buf: Buffer) => {
  writeFileSync(join(dir, file), buf);
  utimesSync(join(dir, file), PAST, PAST);
};

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma;
  cleanup = db.cleanup;
  owner = (await makeUser(prisma)).id;
  m = await import("@/lib/upload-sweep");
});
afterAll(async () => {
  await cleanup();
});
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "sweep-"));
  await prisma.upload.deleteMany();
  await prisma.auditLog.deleteMany();
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("기존 업로드 정리(1회)", () => {
  test("메타데이터가 있는 옛 파일은 정보를 지우고(방향 유지) 수정 시각은 그대로", async () => {
    plant(name(1, "jpg"), jpegWithMetadata({ orientation: 6 }));
    plant(name(2, "png"), pngWithMetadata());
    const r = await m.sweepLegacyUploads(dir);
    expect(r).toMatchObject({ files: 2, stripped: 2, unreadable: [] });
    const jpg = readFileSync(join(dir, name(1, "jpg")));
    expect(hasSecret(jpg)).toEqual([]);
    expect(jpegOrientation(jpg)).toBe(6);
    expect(hasSecret(readFileSync(join(dir, name(2, "png"))))).toEqual([]);
    // 고아 파일 정리의 유예 기간(수정 시각 기준)이 다시 시작되지 않게
    expect(statSync(join(dir, name(1, "jpg"))).mtime).toEqual(PAST);
  });

  test("이미 깨끗한 파일은 건드리지 않음", async () => {
    plant(name(3, "png"), PNG_1x1);
    const r = await m.sweepLegacyUploads(dir);
    expect(r).toMatchObject({ files: 1, stripped: 0, savedBytes: 0 });
    expect(readFileSync(join(dir, name(3, "png")))).toEqual(PNG_1x1);
  });

  test("크기 기록이 0인 업로드는 정리 후 실제 크기로 채움(파일 없는 기록·이미 있는 크기는 그대로)", async () => {
    plant(name(4, "jpg"), jpegWithMetadata());
    plant(name(5, "png"), PNG_1x1);
    await prisma.upload.createMany({
      data: [
        { name: name(4, "jpg"), ownerId: owner, kind: "post", size: 0 },
        { name: name(5, "png"), ownerId: owner, kind: "avatar", size: 999 },
        { name: name(6, "png"), ownerId: owner, kind: "post", size: 0 }, // 파일 없음
      ],
    });
    const r = await sweep();
    expect(r.sizesFilled).toBe(1);
    const size = (n: string) =>
      prisma.upload.findUnique({ where: { name: n } }).then((u) => u?.size);
    expect(await size(name(4, "jpg"))).toBe(
      statSync(join(dir, name(4, "jpg"))).size,
    );
    expect(await size(name(5, "png"))).toBe(999);
    expect(await size(name(6, "png"))).toBe(0);
  });

  test("해석할 수 없는 파일은 그대로 두고 이름을 보고", async () => {
    const junk = Buffer.from("not really a jpeg");
    plant(name(7, "jpg"), junk);
    const r = await sweep();
    expect(r.unreadable).toEqual([name(7, "jpg")]);
    expect(readFileSync(join(dir, name(7, "jpg")))).toEqual(junk);
  });

  test("끝나면 완료 표시를 남기고 다시 돌지 않음, 관리자 감사 기록에 결과 요약", async () => {
    plant(name(1, "jpg"), jpegWithMetadata());
    await m.sweepLegacyUploads(dir);
    const log = await prisma.auditLog.findFirst({
      where: { action: "site.upload-sweep" },
    });
    expect(log?.summary).toMatch(
      /기존 업로드 정리: 파일 1개 중 1개에서 위치·기기 정보 제거/,
    );
    // 완료 뒤 새로 생긴(가상의) 메타데이터 파일은 건드리지 않음 — 1회 작업
    plant(name(2, "jpg"), jpegWithMetadata());
    expect(await m.sweepLegacyUploads(dir)).toEqual({ skipped: true });
    expect(
      hasSecret(readFileSync(join(dir, name(2, "jpg")))).length,
    ).toBeGreaterThan(0);
    expect(await prisma.auditLog.count()).toBe(1);
  });

  test("업로드 형식이 아닌 파일은 무시, 중단돼 남은 임시 파일은 정리", async () => {
    writeFileSync(join(dir, ".gitkeep"), "");
    writeFileSync(join(dir, "notes.txt"), "hello");
    writeFileSync(join(dir, `${name(8, "jpg")}.sweep-tmp`), "half");
    const r = await m.sweepLegacyUploads(dir);
    expect(r).toMatchObject({ files: 0 });
    expect(existsSync(join(dir, ".gitkeep"))).toBe(true);
    expect(existsSync(join(dir, "notes.txt"))).toBe(true);
    expect(readdirSync(dir).some((f) => f.endsWith(".sweep-tmp"))).toBe(false);
  });

  test("업로드 폴더가 없으면 아무것도 하지 않음(완료 표시도 남기지 않음)", async () => {
    const missing = join(dir, "nope");
    expect(await m.sweepLegacyUploads(missing)).toEqual({ skipped: true });
    expect(existsSync(missing)).toBe(false);
  });

  test("파일 하나가 실패해도 나머지는 진행하고, 완료 표시는 남기지 않아 다음 날 다시 시도", async () => {
    plant(name(1, "jpg"), jpegWithMetadata());
    plant(name(2, "jpg"), jpegWithMetadata());
    chmodSync(join(dir, name(1, "jpg")), 0o000); // 이 파일만 읽기 실패
    const r = await m.sweepLegacyUploads(dir);
    chmodSync(join(dir, name(1, "jpg")), 0o644);
    expect(r).toMatchObject({ stripped: 1, failed: 1 });
    expect(existsSync(join(dir, m.SWEEP_MARKER))).toBe(false);
    expect(
      (await m.sweepLegacyUploads(dir)) as { stripped: number },
    ).toMatchObject({ stripped: 1, failed: 0 });
    expect(existsSync(join(dir, m.SWEEP_MARKER))).toBe(true);
  });
});
