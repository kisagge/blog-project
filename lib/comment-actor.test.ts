// 관리자 작성 주체: 글을 볼 때마다(댓글 영역 렌더) 시스템 계정 행을 upsert(쓰기)하던 것을 조회로.
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { setupTestDb } from "@/lib/test-db";

vi.mock("@/lib/dal", () => ({
  getMemberSession: vi.fn(async () => null),
  getSession: vi.fn(async () => ({ role: "admin" })),
}));

type Prisma = (typeof import("@/lib/prisma"))["prisma"];
let prisma: Prisma;
let cleanup: () => Promise<void>;

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma as Prisma;
  cleanup = db.cleanup;
});
afterAll(async () => {
  await cleanup();
});

describe("getCommentActor(관리자)", () => {
  test("시스템 계정 행이 없으면 만들고, 있으면 조회만(읽기 경로에서 쓰지 않음)", async () => {
    const { getCommentActor } = await import("@/lib/comment-actor");
    const first = await getCommentActor();
    expect(first).toMatchObject({ role: "admin", nickname: "관리자" });
    const upsert = vi.spyOn(prisma.user, "upsert");
    vi.resetModules(); // React cache 초기화(요청이 바뀐 것처럼)
    const again = await (await import("@/lib/comment-actor")).getCommentActor();
    expect(again?.userId).toBe(first?.userId);
    expect(upsert).not.toHaveBeenCalled();
    upsert.mockRestore();
  });
});
