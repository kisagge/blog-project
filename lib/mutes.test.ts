import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeUser } from "@/lib/test-factories";

type M = typeof import("@/lib/mutes");
type Prisma = (typeof import("@/lib/prisma"))["prisma"];
let m: M;
let prisma: Prisma;
let cleanup: () => Promise<void>;

beforeAll(async () => {
  const db = await setupTestDb();
  cleanup = db.cleanup;
  prisma = db.prisma as Prisma;
  m = await import("@/lib/mutes");
});
afterAll(async () => {
  await cleanup();
});

describe("mutes", () => {
  test("숨기기·확인·목록·해제(같은 쌍은 한 번만 — 다시 해도 성공)", async () => {
    const me = await makeUser(prisma);
    const a = await makeUser(prisma, { nickname: "숨길A" });
    const b = await makeUser(prisma, { nickname: "숨길B" });
    expect(await m.muteUser(me.id, a.id)).toEqual({ ok: true });
    expect(await m.muteUser(me.id, a.id)).toEqual({ ok: true });
    await m.muteUser(me.id, b.id);
    expect(await m.isMuted(me.id, a.id)).toBe(true);
    expect(await m.isMuted(a.id, me.id)).toBe(false); // 일방향
    expect((await m.getMutedIds(me.id)).sort()).toEqual([a.id, b.id].sort());
    const list = await m.listMutedUsers(me.id);
    expect(list.map((u) => u.nickname).sort()).toEqual(["숨길A", "숨길B"]);
    await m.unmuteUser(me.id, a.id);
    expect(await m.getMutedIds(me.id)).toEqual([b.id]);
  });

  test("자기 자신·없는 회원·관리자·비승인 회원은 거부", async () => {
    const me = await makeUser(prisma);
    const pending = await makeUser(prisma, { status: "pending" });
    const admin = await makeUser(prisma, { role: "admin" });
    expect(await m.muteUser(me.id, me.id)).toEqual({
      ok: false,
      error: "자기 자신은 숨길 수 없습니다.",
    });
    for (const id of ["없는-id", pending.id, admin.id])
      expect((await m.muteUser(me.id, id)).ok).toBe(false);
    expect(await m.getMutedIds(me.id)).toEqual([]);
  });

  test("mutedAmong: 수신자 중 보낸 사람을 숨긴 회원만", async () => {
    const from = await makeUser(prisma);
    const x = await makeUser(prisma);
    const y = await makeUser(prisma);
    await m.muteUser(x.id, from.id);
    expect(await m.mutedAmong([x.id, y.id], from.id)).toEqual(new Set([x.id]));
    expect(await m.mutedAmong([], from.id)).toEqual(new Set());
  });
});
