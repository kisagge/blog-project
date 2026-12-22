import { afterEach, describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/dal", () => ({ verifySession: vi.fn() }));
vi.mock("@/lib/site-config", () => ({
  getPublicEnabled: vi.fn(async () => true),
  getContactEmail: vi.fn(async () => ""),
}));
vi.mock("./contact-email-form", () => ({ default: () => null }));
vi.mock("@/lib/admin-user", () => ({
  getAdminNickname: vi.fn(async () => "관리자"),
  getAdminNotifyOnComment: vi.fn(async () => true),
}));
vi.mock("@/lib/mailer", () => ({
  smtpStatus: vi.fn(() => ({ configured: false })),
}));
vi.mock("@/app/admin/site-actions", () => ({ setSitePublic: vi.fn() }));
vi.mock("./admin-sessions-form", () => ({ default: () => null }));
vi.mock("./smtp-test-form", () => ({ default: () => null }));
vi.mock("./admin-nickname-form", () => ({ default: () => null }));
vi.mock("./admin-notify-form", () => ({ default: () => null }));

import AdminSettingsPage from "@/app/admin/settings/page";

afterEach(() => vi.unstubAllEnvs());

describe("관리자 설정 — 비밀번호 강도 경고", () => {
  test("2단계 인증 없이 짧은 비밀번호면 경고(값은 보이지 않음)", async () => {
    vi.stubEnv("ADMIN_PASSWORD", "short-pw");
    vi.stubEnv("ADMIN_TOTP_SECRET", "");
    render(await AdminSettingsPage());
    const box = screen.getByRole("status");
    expect(box).toHaveTextContent("관리자 계정 보안");
    expect(box).toHaveTextContent(/16자 미만/);
    expect(box).not.toHaveTextContent("short-pw");
  });

  test("충분히 길면 경고 없음", async () => {
    vi.stubEnv("ADMIN_PASSWORD", "x".repeat(20));
    render(await AdminSettingsPage());
    expect(screen.queryByText("관리자 계정 보안")).toBeNull();
  });
});
