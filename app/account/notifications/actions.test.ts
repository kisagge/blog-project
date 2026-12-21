// @vitest-environment node
import { describe, expect, test, vi } from "vitest";

vi.mock("@/lib/dal", () => ({
  getMemberSession: vi.fn(async () => ({ role: "member", userId: "u1" })),
}));
vi.mock("@/lib/notifications", () => ({ setNotificationPrefs: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { updateNotificationPrefsAction } from "@/app/account/notifications/actions";
import { setNotificationPrefs } from "@/lib/notifications";
import { formData } from "@/test/helpers";

describe("updateNotificationPrefsAction", () => {
  test("블로그 새 글 체크도 저장", async () => {
    await updateNotificationPrefsAction(
      undefined,
      formData({ onSitePost: "on" }),
    );
    expect(setNotificationPrefs).toHaveBeenLastCalledWith(
      "u1",
      expect.objectContaining({ onSitePost: true, onReply: false }),
    );
  });

  test("체크된 항목만 켜짐(팔로우한 회원의 새 글 포함)", async () => {
    await updateNotificationPrefsAction(
      undefined,
      formData({ onReply: "on", onFollowedPost: "on" }),
    );
    expect(setNotificationPrefs).toHaveBeenCalledWith("u1", {
      onReply: true,
      onComment: false,
      onMention: false,
      onFollow: false,
      onFollowedPost: true,
      onSitePost: false, // 체크하지 않음
    });
  });
});

describe("알림 설정 요청 한도", () => {
  test("회원당 한도(ACTION_LIMITS.notificationPrefs)를 넘으면 저장하지 않고 안내", async () => {
    const { ACTION_LIMITS, TOO_MANY_REQUESTS } =
      await import("@/lib/rate-limit");
    const { getMemberSession } = await import("@/lib/dal");
    vi.mocked(getMemberSession).mockResolvedValue({
      role: "member",
      userId: "limit-u",
    } as never);
    vi.mocked(setNotificationPrefs).mockClear();
    for (let i = 0; i < ACTION_LIMITS.notificationPrefs.limit; i++)
      await updateNotificationPrefsAction(undefined, formData({}));
    expect(
      await updateNotificationPrefsAction(undefined, formData({})),
    ).toEqual({
      error: TOO_MANY_REQUESTS,
    });
    expect(setNotificationPrefs).toHaveBeenCalledTimes(
      ACTION_LIMITS.notificationPrefs.limit,
    );
  });
});
