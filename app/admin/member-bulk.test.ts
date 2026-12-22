// @vitest-environment node
// 가입 신청 일괄 승인·거절된 신청 되돌리기(관리자).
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

vi.mock("@/lib/dal", () => ({ verifySession: vi.fn() }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/mailer", () => ({
  sendSignupResult: vi.fn(),
  sendSignupResults: vi.fn(async () => {}),
}));

type Prisma = (typeof import("@/lib/prisma"))["prisma"];
let prisma: Prisma;
let cleanup: () => Promise<void>;
let A: typeof import("@/app/admin/member-actions");

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma as Prisma;
  cleanup = db.cleanup;
  A = await import("@/app/admin/member-actions");
});
afterAll(async () => {
  await cleanup();
});
beforeEach(() => vi.clearAllMocks());

const pending = (email: string, verified = true) =>
  prisma.user.create({
    data: {
      email,
      nickname: email.split("@")[0],
      passwordHash: "-",
      status: "pending",
      emailVerifiedAt: verified ? new Date() : null,
    },
  });

describe("가입 신청 일괄 승인", () => {
  test("선택한 신청을 한 번에 승인 — 승인된 사람에게 메일(한 번에 묶어)·사람마다 감사 기록, 인증 전·이미 처리된 신청은 건너뜀", async () => {
    const a = await pending("bulk-a@x.com");
    const b = await pending("bulk-b@x.com");
    const c = await pending("bulk-c@x.com", false); // 이메일 인증 전
    const f = new FormData();
    for (const id of [a.id, b.id, c.id, "없는id"]) f.append("ids", id);
    await A.approveUsersAction(f);
    const status = async (id: string) =>
      (await prisma.user.findUniqueOrThrow({ where: { id } })).status;
    expect([
      await status(a.id),
      await status(b.id),
      await status(c.id),
    ]).toEqual(["approved", "approved", "pending"]);
    const { sendSignupResult, sendSignupResults } =
      await import("@/lib/mailer");
    const { logAudit } = await import("@/lib/audit");
    expect(sendSignupResult).not.toHaveBeenCalled(); // 한 명씩 보내지 않음
    expect(sendSignupResults).toHaveBeenCalledTimes(1);
    expect(
      vi
        .mocked(sendSignupResults)
        .mock.calls[0][0].map((m) => [m.email, m.result]),
    ).toEqual([
      ["bulk-a@x.com", "approved"],
      ["bulk-b@x.com", "approved"],
    ]);
    expect(logAudit).toHaveBeenCalledTimes(2);
  });

  test("한 번에 처리할 수 있는 수에 상한(100) — 넘는 id는 무시", async () => {
    const f = new FormData();
    for (let i = 0; i < 150; i++) f.append("ids", `x${i}`);
    const spy = vi.spyOn(prisma.user, "updateMany");
    await A.approveUsersAction(f);
    expect(spy.mock.calls.length).toBeLessThanOrEqual(100);
    spy.mockRestore();
  });
});

describe("거절된 신청 되돌리기", () => {
  test("거절 → 승인 대기로, 감사 기록", async () => {
    const u = await pending("restore@x.com");
    await prisma.user.update({
      where: { id: u.id },
      data: {
        status: "rejected",
        rejectionReason: "사유",
        rejectedAt: new Date(),
      },
    });
    await A.restoreRejectedAction(
      (() => {
        const f = new FormData();
        f.set("id", u.id);
        return f;
      })(),
    );
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).status,
    ).toBe("pending");
    const { logAudit } = await import("@/lib/audit");
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "member.restore", targetId: u.id }),
    );
  });
});

describe("일괄 승인 메일은 응답을 붙잡지 않음", () => {
  test("메일 서버가 느려도(끝나지 않아도) 승인 처리는 바로 끝나고, 메일 실패는 승인을 되돌리지 않음", async () => {
    const { sendSignupResults } = await import("@/lib/mailer");
    vi.mocked(sendSignupResults).mockImplementationOnce(
      () => new Promise(() => {}),
    );
    const a = await pending("slow-mail@x.com");
    const f = new FormData();
    f.append("ids", a.id);
    await expect(
      Promise.race([
        A.approveUsersAction(f).then(() => "끝남"),
        new Promise((r) => setTimeout(() => r("매달림"), 1000)),
      ]),
    ).resolves.toBe("끝남");
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: a.id } })).status,
    ).toBe("approved");

    vi.mocked(sendSignupResults).mockRejectedValueOnce(new Error("smtp down"));
    const warn = vi.spyOn(console, "error").mockImplementation(() => {});
    const b = await pending("fail-mail@x.com");
    const g = new FormData();
    g.append("ids", b.id);
    await A.approveUsersAction(g);
    await new Promise((r) => setTimeout(r, 0));
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: b.id } })).status,
    ).toBe("approved");
    warn.mockRestore();
  });
});
