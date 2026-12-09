// @vitest-environment node
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";

let m: typeof import("@/lib/nickname-backfill");
let prisma: Awaited<ReturnType<typeof setupTestDb>>["prisma"];
let cleanup: () => Promise<void>;

// 비교 키 도입 전 상태의 회원(키 없음)
const legacy = (
  email: string,
  nickname: string,
  createdAt: string,
  extra = {},
) =>
  prisma.user.create({
    data: {
      email,
      nickname,
      passwordHash: "-",
      status: "approved",
      createdAt: new Date(createdAt),
      ...extra,
    },
  });

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma;
  cleanup = db.cleanup;
  m = await import("@/lib/nickname-backfill");
});
afterAll(async () => {
  await cleanup();
});

describe("기존 회원 닉네임 비교 키 채우기(기동 시 1회)", () => {
  test("키를 채우고, 보이지 않는 문자가 있던 닉네임은 정리, 겹치면 먼저 가입한 회원만 키를 갖고 감사 로그로 알림", async () => {
    await legacy("old-1@x.com", "Alice", "2026-01-01");
    await legacy("old-2@x.com", "alice", "2026-02-01"); // 대소문자만 다름 — 나중 가입
    await legacy("old-3@x.com", "숨은​닉", "2026-03-01");
    await legacy("gone@x.com", "탈퇴한 회원", "2026-01-15", {
      role: "withdrawn",
      status: "withdrawn",
    });

    const r = await m.backfillNicknameKeys();
    expect(r).toEqual({ filled: 2, collisions: 1 });
    const by = (email: string) => prisma.user.findUnique({ where: { email } });
    expect(await by("old-1@x.com")).toMatchObject({
      nickname: "Alice",
      nicknameKey: "alice",
    });
    expect(await by("old-2@x.com")).toMatchObject({
      nickname: "alice",
      nicknameKey: null,
    });
    expect(await by("old-3@x.com")).toMatchObject({
      nickname: "숨은닉",
      nicknameKey: "숨은닉",
    });
    expect((await by("gone@x.com"))?.nicknameKey).toBeNull(); // 탈퇴 회원은 대상 아님
    const log = await prisma.auditLog.findFirst({
      where: { action: "member.nickname-collision" },
    });
    expect(log?.summary).toContain("alice");
    expect(log?.targetId).toBe((await by("old-2@x.com"))!.id);
  });

  test("다시 실행하면 할 일이 없음(겹친 회원은 매번 다시 시도하되 감사 로그는 한 번만)", async () => {
    expect(await m.backfillNicknameKeys()).toEqual({
      filled: 0,
      collisions: 1,
    });
    expect(
      await prisma.auditLog.count({
        where: { action: "member.nickname-collision" },
      }),
    ).toBe(1);
  });

  test("보이는 글자가 없어지는 닉네임은 원래 모양 그대로 두고 키도 비움(관리자가 정리)", async () => {
    await legacy("blank@x.com", "​ㅤ", "2026-04-01");
    await m.backfillNicknameKeys();
    expect(
      await prisma.user.findUnique({ where: { email: "blank@x.com" } }),
    ).toMatchObject({
      nickname: "​ㅤ",
      nicknameKey: null,
    });
  });
});
