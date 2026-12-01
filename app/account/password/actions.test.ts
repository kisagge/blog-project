// @vitest-environment node
// 로그인 상태 비밀번호 변경: 현재 비밀번호 확인 → 변경(다른 기기 로그아웃) → 이 기기는 새 세션 → 변경 알림 메일.
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/dal", () => ({ getMemberSession: vi.fn() }));
vi.mock("@/lib/session", () => ({ createMemberSession: vi.fn() }));
vi.mock("@/lib/users", () => ({
  changeMemberPassword: vi.fn(),
  WRONG_CURRENT_PASSWORD: "현재 비밀번호가 올바르지 않습니다.",
}));
vi.mock("@/lib/mailer", () => ({ sendPasswordChanged: vi.fn() }));

import { changePasswordAction } from "@/app/account/password/actions";
import { getMemberSession } from "@/lib/dal";
import { createMemberSession } from "@/lib/session";
import { changeMemberPassword } from "@/lib/users";
import { sendPasswordChanged } from "@/lib/mailer";
import { LOGIN_REQUIRED } from "@/lib/form-state";
import { ACTION_LIMITS, TOO_MANY_REQUESTS } from "@/lib/rate-limit";
import { formData } from "@/test/helpers";

const valid = {
  current: "Old1!aaaa",
  password: "New1!bbbb",
  confirm: "New1!bbbb",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getMemberSession).mockResolvedValue({
    role: "member",
    userId: "u1",
    nickname: "닉",
  } as never);
  vi.mocked(changeMemberPassword).mockResolvedValue({
    ok: true,
    value: { nickname: "닉", sessionVersion: 3, email: "me@x.com" },
  });
});

describe("changePasswordAction", () => {
  test("비로그인 → 안내", async () => {
    vi.mocked(getMemberSession).mockResolvedValue(null as never);
    expect(await changePasswordAction(undefined, formData(valid))).toEqual({
      error: LOGIN_REQUIRED,
    });
  });

  test("입력 오류는 필드별, 변경 시도 없음", async () => {
    const r = await changePasswordAction(
      undefined,
      formData({ ...valid, confirm: "x" }),
    );
    expect(r?.errors?.confirm).toEqual(["비밀번호가 일치하지 않습니다."]);
    expect(changeMemberPassword).not.toHaveBeenCalled();
  });

  test("현재 비밀번호가 틀리면 그 칸에 오류", async () => {
    vi.mocked(changeMemberPassword).mockResolvedValue({
      ok: false,
      error: "현재 비밀번호가 올바르지 않습니다.",
    });
    const r = await changePasswordAction(undefined, formData(valid));
    expect(r?.errors?.current).toEqual(["현재 비밀번호가 올바르지 않습니다."]);
    expect(createMemberSession).not.toHaveBeenCalled();
  });

  test("성공: 이 기기는 새 세션(새 버전)으로 로그인 유지 + 변경 알림 메일, 메일 실패는 무시", async () => {
    vi.mocked(sendPasswordChanged).mockRejectedValueOnce(new Error("smtp"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await changePasswordAction(undefined, formData(valid))).toEqual({
      done: true,
    });
    expect(changeMemberPassword).toHaveBeenCalledWith(
      "u1",
      "Old1!aaaa",
      "New1!bbbb",
    );
    expect(createMemberSession).toHaveBeenCalledWith("u1", "닉", 3);
    expect(sendPasswordChanged).toHaveBeenCalledWith("me@x.com", "닉");
    err.mockRestore();
  });

  test("현재 비밀번호 대입 방지: 회원당 요청 제한", async () => {
    vi.mocked(getMemberSession).mockResolvedValue({
      role: "member",
      userId: "rl",
      nickname: "n",
    } as never);
    vi.mocked(changeMemberPassword).mockResolvedValue({
      ok: false,
      error: "현재 비밀번호가 올바르지 않습니다.",
    });
    for (let i = 0; i < ACTION_LIMITS.passwordChange.limit; i++)
      await changePasswordAction(undefined, formData(valid));
    expect(await changePasswordAction(undefined, formData(valid))).toEqual({
      error: TOO_MANY_REQUESTS,
    });
  });
});
