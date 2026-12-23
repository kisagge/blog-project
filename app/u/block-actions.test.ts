// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/site-config", () => ({ guardPublicAccess: vi.fn() }));
vi.mock("@/lib/dal", () => ({ getMemberSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/blocks", () => ({
  blockUser: vi.fn(async () => ({ ok: true })),
  unblockUser: vi.fn(async () => {}),
}));

import { blockAction, unblockAction } from "@/app/u/block-actions";
import { getMemberSession } from "@/lib/dal";
import { blockUser, unblockUser } from "@/lib/blocks";
import { guardPublicAccess } from "@/lib/site-config";
import { revalidatePath } from "next/cache";
import { LOGIN_REQUIRED } from "@/lib/form-state";
import { ACTION_LIMITS, TOO_MANY_REQUESTS } from "@/lib/rate-limit";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getMemberSession).mockResolvedValue({
    role: "member",
    userId: "blk-me",
  } as never);
});

describe("차단 액션", () => {
  test("점검 가드 → 회원 확인 → 차단/해제, 프로필·숨김 목록 갱신", async () => {
    expect(await blockAction("t1")).toEqual({ blocked: true });
    expect(guardPublicAccess).toHaveBeenCalled();
    expect(blockUser).toHaveBeenCalledWith("blk-me", "t1");
    expect(revalidatePath).toHaveBeenCalledWith("/u/t1");
    expect(revalidatePath).toHaveBeenCalledWith("/account/muted");
    expect(await unblockAction("t1")).toEqual({ blocked: false });
    expect(unblockUser).toHaveBeenCalledWith("blk-me", "t1");
  });

  test("비로그인은 거부, 실패는 문구 그대로", async () => {
    vi.mocked(getMemberSession).mockResolvedValueOnce(null);
    expect(await blockAction("t1")).toEqual({ error: LOGIN_REQUIRED });
    vi.mocked(blockUser).mockResolvedValueOnce({
      ok: false,
      error: "차단할 수 없는 회원입니다.",
    });
    expect(await blockAction("t1")).toEqual({
      error: "차단할 수 없는 회원입니다.",
    });
  });

  test("회원당 요청 한도(ACTION_LIMITS.block)", async () => {
    vi.mocked(getMemberSession).mockResolvedValue({
      role: "member",
      userId: "blk-limit",
    } as never);
    for (let i = 0; i < ACTION_LIMITS.block.limit; i++) await blockAction("t1");
    expect(await blockAction("t1")).toEqual({ error: TOO_MANY_REQUESTS });
  });
});
