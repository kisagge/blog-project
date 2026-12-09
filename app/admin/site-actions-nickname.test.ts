import { describe, expect, test, vi } from "vitest";

const { setAdminNickname, logAudit } = vi.hoisted(() => ({
  setAdminNickname: vi.fn(),
  logAudit: vi.fn(),
}));
vi.mock("@/lib/dal", () => ({ verifySession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/admin-user", () => ({
  setAdminNickname,
  bumpAdminSessionVersion: vi.fn(),
}));
vi.mock("@/lib/audit", () => ({ logAudit }));

import { setAdminNicknameAction } from "@/app/admin/site-actions";

const form = (nickname: string) => {
  const f = new FormData();
  f.set("nickname", nickname);
  return f;
};

describe("setAdminNicknameAction", () => {
  test("회원과 겹치면 칸 오류 + 입력 유지, 감사 기록 없음", async () => {
    setAdminNickname.mockResolvedValueOnce({
      ok: false,
      error: "이미 사용 중인 닉네임입니다.",
    });
    expect(await setAdminNicknameAction(undefined, form("운 영 자"))).toEqual({
      errors: { nickname: ["이미 사용 중인 닉네임입니다."] },
      values: { nickname: "운 영 자" },
    });
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("저장되면 정리된 닉네임으로 감사 기록·완료", async () => {
    setAdminNickname.mockResolvedValueOnce({ ok: true, value: "블로그 주인" });
    expect(
      await setAdminNicknameAction(undefined, form(" 블로그​ 주인 ")),
    ).toEqual({
      done: true,
      values: { nickname: "블로그 주인" },
    });
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "admin.nickname",
        summary: "관리자 닉네임 변경: 블로그 주인",
      }),
    );
  });
});
