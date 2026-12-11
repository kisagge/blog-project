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
