import { vi } from "vitest";
vi.mock("@/lib/dal", () => ({ verifySession: vi.fn() }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/session", () => ({ createAdminSession: vi.fn() }));
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";

let prisma: Awaited<ReturnType<typeof setupTestDb>>["prisma"];
let cleanup: () => Promise<void>;

beforeAll(async () => {
  const db = await setupTestDb();
  cleanup = db.cleanup;
  prisma = db.prisma;
});
afterAll(async () => {
  await cleanup();
});

describe("saveAboutAction", () => {
  const fd = (content: string) => {
    const f = new FormData();
    f.set("content", content);
    return f;
  };

  test("관리자 세션 확인 후 저장 + 감사 로그 + 레이아웃 재검증", async () => {
    const { saveAboutAction } = await import("@/app/admin/site-actions");
    const { verifySession } = await import("@/lib/dal");
    const { logAudit } = await import("@/lib/audit");
    const { revalidatePath } = await import("next/cache");

    await expect(
      saveAboutAction({}, fd("# 소개\n\n반가워요")),
    ).resolves.toEqual({ done: true });
    expect(verifySession).toHaveBeenCalled();
    const row = await prisma.siteConfig.findUnique({ where: { id: 1 } });
    expect(row?.aboutContent).toBe("# 소개\n\n반가워요");
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "site.about", targetType: "site" }),
    );
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  test("길이 초과는 저장하지 않고 에러 반환", async () => {
    const { saveAboutAction } = await import("@/app/admin/site-actions");
    const { ABOUT_MAX_LENGTH } = await import("@/lib/validation");
    const res = await saveAboutAction({}, fd("x".repeat(ABOUT_MAX_LENGTH + 1)));
    expect(res?.error).toMatch(/이하로 입력/);
    const row = await prisma.siteConfig.findUnique({ where: { id: 1 } });
    expect(row?.aboutContent).toBe("# 소개\n\n반가워요"); // 이전 값 유지
  });
});

describe("logoutOtherAdminSessionsAction", () => {
  test("관리자 세션 버전 +1(다른 기기 관리자 세션 무효) → 이 기기는 새 버전으로 재발급 + 감사 로그", async () => {
    const { logoutOtherAdminSessionsAction } =
      await import("@/app/admin/site-actions");
    const { verifySession } = await import("@/lib/dal");
    const { logAudit } = await import("@/lib/audit");
    const { createAdminSession } = await import("@/lib/session");
    const { ensureAdminUser, getAdminSessionVersion } =
      await import("@/lib/admin-user");
    const before = (await ensureAdminUser()).sessionVersion;

    await expect(logoutOtherAdminSessionsAction(undefined)).resolves.toEqual({
      done: true,
    });
    expect(verifySession).toHaveBeenCalled();
    expect(await getAdminSessionVersion()).toBe(before + 1);
    expect(createAdminSession).toHaveBeenCalledWith(before + 1);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "admin.sessions",
        targetType: "admin",
      }),
    );
  });
});

describe("setAdminCommentNotifyAction", () => {
  test("관리자 글 댓글 알림 끄기·켜기(예전엔 끌 방법이 없었음) — 관리자 알림을 받는 계정 행에 저장", async () => {
    const { setAdminCommentNotifyAction } =
      await import("@/app/admin/site-actions");
    const { verifySession } = await import("@/lib/dal");
    const { getAdminUser } = await import("@/lib/admin-user");
    const off = new FormData();
    expect(await setAdminCommentNotifyAction(undefined, off)).toEqual({
      done: true,
      values: { onComment: "" },
    });
    expect(verifySession).toHaveBeenCalled();
    const prisma = (await import("@/lib/prisma")).prisma;
    const admin = await getAdminUser();
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: admin.id } }))
        .notifyOnComment,
    ).toBe(false);
    const on = new FormData();
    on.set("onComment", "on");
    await setAdminCommentNotifyAction(undefined, on);
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: admin.id } }))
        .notifyOnComment,
    ).toBe(true);
  });
});

describe("setContactEmailAction", () => {
  const fd = (email: string) => {
    const f = new FormData();
    f.set("email", email);
    return f;
  };
  test("관리자 확인 후 저장 + 감사 기록 + 레이아웃 재검증, 틀린 형식은 칸 오류", async () => {
    const { setContactEmailAction } = await import("@/app/admin/site-actions");
    const { verifySession } = await import("@/lib/dal");
    const { logAudit } = await import("@/lib/audit");
    const { revalidatePath } = await import("next/cache");
    vi.mocked(logAudit).mockClear();
    await expect(
      setContactEmailAction(undefined, fd("bad")),
    ).resolves.toMatchObject({
      errors: { email: [expect.any(String)] },
      values: { email: "bad" },
    });
    expect(logAudit).not.toHaveBeenCalled();
    await expect(
      setContactEmailAction(undefined, fd(" help@example.com ")),
    ).resolves.toEqual({
      done: true,
      values: { email: "help@example.com" },
    });
    expect(verifySession).toHaveBeenCalled();
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "admin.contact" }),
    );
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
    expect(
      (await prisma.siteConfig.findUnique({ where: { id: 1 } }))?.contactEmail,
    ).toBe("help@example.com");
  });
});
