// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/dal", () => ({ verifySession: vi.fn() }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/session", () => ({ createAdminSession: vi.fn() }));
vi.mock("@/lib/mailer", () => ({ sendTestMail: vi.fn() }));

import { sendTestMailAction } from "@/app/admin/site-actions";
import { verifySession } from "@/lib/dal";
import { logAudit } from "@/lib/audit";
import { sendTestMail } from "@/lib/mailer";
import { ACTION_LIMITS, TOO_MANY_REQUESTS } from "@/lib/rate-limit";
import { formData } from "@/test/helpers";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(sendTestMail).mockResolvedValue({ ok: true });
});

describe("sendTestMailAction", () => {
  test("관리자 확인 → 지정 주소로 발송 + 감사 로그", async () => {
    expect(
      await sendTestMailAction(undefined, formData({ email: " Ops@X.com " })),
    ).toEqual({ done: true });
    expect(verifySession).toHaveBeenCalled();
    expect(sendTestMail).toHaveBeenCalledWith("ops@x.com");
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "site.smtp-test", targetType: "site" }),
    );
  });

  test("이메일 형식 오류는 필드 오류, 발송 안 함", async () => {
    const r = await sendTestMailAction(undefined, formData({ email: "nope" }));
    expect(r?.errors?.email).toEqual(["올바른 이메일을 입력하세요."]);
    expect(sendTestMail).not.toHaveBeenCalled();
  });

  test("발송 실패 메시지를 그대로 안내(입력 유지)", async () => {
    vi.mocked(sendTestMail).mockResolvedValue({
      ok: false,
      error: "Invalid login: 535",
    });
    expect(
      await sendTestMailAction(undefined, formData({ email: "ops@x.com" })),
    ).toEqual({
      error: "발송 실패: Invalid login: 535",
      values: { email: "ops@x.com" },
    });
  });

  test("남용 방지: 한도를 넘으면 차단", async () => {
    for (let i = 0; i < ACTION_LIMITS.smtpTest.limit; i++)
      await sendTestMailAction(undefined, formData({ email: "a@x.com" }));
    expect(
      await sendTestMailAction(undefined, formData({ email: "a@x.com" })),
    ).toEqual({ error: TOO_MANY_REQUESTS });
  });
});
