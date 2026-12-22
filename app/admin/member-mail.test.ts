// @vitest-environment node
// 승인·거절 결과 메일: 처리 후 신청자에게 알리고, 메일 실패는 승인·거절을 막지 않는다.
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/dal", () => ({ verifySession: vi.fn() }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/users", () => ({
  approveUser: vi.fn(async () => true),
  rejectUser: vi.fn(async () => true),
  blockUser: vi.fn(async () => true),
  unblockUser: vi.fn(async () => true),
}));
vi.mock("@/lib/mailer", () => ({ sendSignupResult: vi.fn() }));
vi.mock("@/lib/site-config", () => ({
  readContactEmail: vi.fn(async () => ""),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(async () => ({ email: "a@x.com", nickname: "신청자" })),
    },
  },
}));

import {
  approveUserAction,
  rejectUserAction,
} from "@/app/admin/member-actions";
import { approveUser, rejectUser } from "@/lib/users";
import { sendSignupResult } from "@/lib/mailer";
import { formData } from "@/test/helpers";

beforeEach(() => vi.clearAllMocks());

describe("가입 결과 메일", () => {
  test("승인 → 승인 메일", async () => {
    await approveUserAction(formData({ id: "u1" }));
    expect(approveUser).toHaveBeenCalledWith("u1");
    expect(sendSignupResult).toHaveBeenCalledWith(
      "a@x.com",
      "신청자",
      "approved",
      undefined,
    );
  });

  test("이메일 인증 전 신청(승인 거부)은 메일·기록 없음", async () => {
    vi.mocked(approveUser).mockResolvedValueOnce(false);
    await approveUserAction(formData({ id: "u1" }));
    expect(sendSignupResult).not.toHaveBeenCalled();
  });

  test("거절 → 거절 메일(사유는 전달하지 않음)", async () => {
    await rejectUserAction(formData({ id: "u1", reason: "내부 사유" }));
    expect(rejectUser).toHaveBeenCalledWith("u1", "내부 사유");
    expect(sendSignupResult).toHaveBeenCalledWith(
      "a@x.com",
      "신청자",
      "rejected",
      undefined,
    );
  });

  test("메일 전송 실패해도 승인은 완료(예외 전파 없음)", async () => {
    vi.mocked(sendSignupResult).mockRejectedValueOnce(new Error("smtp down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(
      approveUserAction(formData({ id: "u1" })),
    ).resolves.toBeUndefined();
    expect(approveUser).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe("상태가 이미 바뀐 회원(오래 열어 둔 탭)", () => {
  test("거절·차단·해제가 실제로 바뀌지 않았으면 메일·감사 기록을 남기지 않는다", async () => {
    const { blockUserAction, unblockUserAction } =
      await import("@/app/admin/member-actions");
    const { blockUser, unblockUser } = await import("@/lib/users");
    const { logAudit } = await import("@/lib/audit");
    vi.mocked(rejectUser).mockResolvedValueOnce(false);
    vi.mocked(blockUser).mockResolvedValueOnce(false);
    vi.mocked(unblockUser).mockResolvedValueOnce(false);
    await rejectUserAction(formData({ id: "u1", reason: "" }));
    await blockUserAction(formData({ id: "u1" }));
    await unblockUserAction(formData({ id: "u1" }));
    expect(sendSignupResult).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });
});

describe("거절 메일의 문의 이메일", () => {
  test("문의 이메일이 설정돼 있으면 거절 메일에 함께 넘긴다", async () => {
    const { readContactEmail } = await import("@/lib/site-config");
    vi.mocked(readContactEmail).mockResolvedValueOnce("help@example.com");
    vi.mocked(sendSignupResult).mockClear();
    await rejectUserAction(formData({ id: "u1", reason: "" }));
    expect(sendSignupResult).toHaveBeenCalledWith(
      "a@x.com",
      "신청자",
      "rejected",
      "help@example.com",
    );
  });
});
