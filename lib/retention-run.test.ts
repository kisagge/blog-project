// 하루 1회 보존 정리 실행(runRetention): 기록 정리 → 고아 업로드 정리 → 기존 업로드 1회 정리 순서,
// 업로드 정리가 실패해도 나머지 결과는 로그에 남는다.
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import { setupTestDb } from "@/lib/test-db";

const { prune, sweep } = vi.hoisted(() => ({
  prune: vi.fn(),
  sweep: vi.fn(),
}));
vi.mock("@/lib/upload-cleanup", () => ({ pruneOrphanUploads: prune }));
vi.mock("@/lib/upload-sweep", () => ({ sweepLegacyUploads: sweep }));

let m: typeof import("@/lib/retention");
let cleanup: () => Promise<void>;

beforeAll(async () => {
  cleanup = (await setupTestDb()).cleanup;
  m = await import("@/lib/retention");
});
afterAll(async () => {
  await cleanup();
});
beforeEach(() => {
  prune.mockResolvedValue({ deleted: 2 });
});

describe("runRetention", () => {
  test("한 단계가 실패해도 나머지 단계는 돌고, 끝에 실패를 알림(작업 상태에 실패로 기록되게)", async () => {
    prune.mockRejectedValueOnce(new Error("EACCES"));
    sweep.mockResolvedValue({ skipped: true });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(m.runRetention()).rejects.toThrow(/orphanUploads/);
    expect(sweep).toHaveBeenCalled(); // 고아 업로드 정리 실패 뒤 단계도 실행
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/orphanUploads=error .*uploadSweep=done/),
    );
    log.mockRestore();
    err.mockRestore();
  });

  test("고아 업로드 정리 뒤 기존 업로드 정리 결과까지 한 줄로 로그", async () => {
    sweep.mockResolvedValue({
      files: 5,
      stripped: 3,
      savedBytes: 4096,
      sizesFilled: 4,
      unreadable: [],
      failed: 0,
    });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await m.runRetention();
    expect(prune.mock.invocationCallOrder[0]).toBeLessThan(
      sweep.mock.invocationCallOrder[0],
    );
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(
        /orphanUploads=2 .*uploadSweep=files:5,stripped:3,sizesFilled:4,unreadable:0,failed:0/,
      ),
    );
    log.mockRestore();
  });

  test("이미 끝났으면 uploadSweep=done", async () => {
    sweep.mockResolvedValue({ skipped: true });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await m.runRetention();
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/uploadSweep=done/));
    log.mockRestore();
  });

  test("업로드 정리가 실패해도 나머지 결과는 로그에 남고 예외를 밖으로 던지지 않음", async () => {
    sweep.mockRejectedValue(new Error("EACCES"));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(m.runRetention()).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/orphanUploads=2 .*uploadSweep=error/),
    );
    expect(err).toHaveBeenCalledWith("[retention] upload-sweep", "EACCES");
    log.mockRestore();
    err.mockRestore();
  });
});
