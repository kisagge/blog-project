// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/site-config", () => ({ guardPublicAccess: vi.fn() }));
vi.mock("@/lib/dal", () => ({ getMemberSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/mutes", () => ({
  muteUser: vi.fn(async () => ({ ok: true })),
  unmuteUser: vi.fn(async () => {}),
}));

import { muteAction, unmuteAction } from "@/app/u/mute-actions";
import { getMemberSession } from "@/lib/dal";
import { muteUser, unmuteUser } from "@/lib/mutes";
import { LOGIN_REQUIRED } from "@/lib/form-state";
import { ACTION_LIMITS, TOO_MANY_REQUESTS } from "@/lib/rate-limit";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getMemberSession).mockResolvedValue({
    role: "member",
    userId: "me",
  } as never);
});

describe("mute actions", () => {
  test("비로그인은 안내", async () => {
    vi.mocked(getMemberSession).mockResolvedValue(null as never);
    expect(await muteAction("t")).toEqual({ error: LOGIN_REQUIRED });
  });

  test("숨기기·해제는 세션 회원 기준", async () => {
    expect(await muteAction("t")).toEqual({ muted: true });
    expect(muteUser).toHaveBeenCalledWith("me", "t");
    expect(await unmuteAction("t")).toEqual({ muted: false });
    expect(unmuteUser).toHaveBeenCalledWith("me", "t");
  });

  test("거부 사유는 그대로", async () => {
    vi.mocked(muteUser).mockResolvedValueOnce({
      ok: false,
      error: "자기 자신은 숨길 수 없습니다.",
    });
    expect(await muteAction("me")).toEqual({
      error: "자기 자신은 숨길 수 없습니다.",
    });
  });

  test("토글 남용 방지 한도", async () => {
    vi.mocked(getMemberSession).mockResolvedValue({
      role: "member",
      userId: "rl",
    } as never);
    for (let i = 0; i < ACTION_LIMITS.mute.limit; i++) await muteAction("t");
    expect(await muteAction("t")).toEqual({ error: TOO_MANY_REQUESTS });
  });
});
