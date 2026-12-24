import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/public-cache", () => ({ clearPublicCaches: vi.fn() }));
vi.mock("@/lib/site-config", () => ({ guardPublicAccess: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    const e = new Error("NEXT_REDIRECT") as Error & { url?: string };
    e.url = url;
    throw e;
  }),
}));
vi.mock("@/lib/dal", () => ({
  getMemberSession: vi.fn(async () => ({
    role: "member",
    userId: "u1",
    nickname: "n",
  })),
}));
vi.mock("@/lib/member-posts", () => ({
  saveDraft: vi.fn(async () => ({ ok: true, value: { id: "d1" } })),
  publishPost: vi.fn(async () => ({ ok: true, value: { slug: "s1" } })),
  deleteMyPost: vi.fn(),
  unpublishPost: vi.fn(async () => ({ ok: true, value: { id: "p1" } })),
}));

import { submitPost } from "@/app/account/posts/actions";
import { redirect } from "next/navigation";
import { formData } from "@/test/helpers";

beforeEach(() => {
  vi.mocked(redirect).mockClear();
});

describe("submitPost", () => {
  test("임시저장 후엔 '내 글' 탭으로(프로필 탭이 아니라)", async () => {
    await expect(
      submitPost(
        undefined,
        formData({ intent: "draft", title: "제목", content: "본문", tags: "" }),
      ),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/account/posts");
  });

  test("게시 후엔 글 상세로", async () => {
    await expect(
      submitPost(
        undefined,
        formData({
          intent: "publish",
          title: "제목",
          content: "본문",
          tags: "",
        }),
      ),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/feed/s1");
  });
});

describe("unpublishPostAction", () => {
  test("내 글 게시 취소 → 결과 그대로(오류면 안내 문구), 로그인 안 했으면 거부", async () => {
    const { unpublishPostAction } = await import("@/app/account/posts/actions");
    const { unpublishPost } = await import("@/lib/member-posts");
    const { getMemberSession } = await import("@/lib/dal");
    expect(await unpublishPostAction("p1")).toEqual({ ok: true });
    expect(unpublishPost).toHaveBeenCalledWith("u1", "p1");
    vi.mocked(unpublishPost).mockResolvedValueOnce({
      ok: false,
      error: "임시저장이 가득",
    });
    expect(await unpublishPostAction("p1")).toEqual({
      ok: false,
      error: "임시저장이 가득",
    });
    vi.mocked(getMemberSession).mockResolvedValueOnce(null);
    expect(await unpublishPostAction("p1")).toMatchObject({ ok: false });
  });
});

describe("글 쓰기·수정·삭제·게시 취소 요청 한도(합산)", () => {
  test("회원당 한도(ACTION_LIMITS.postWrite)를 넘으면 처리하지 않고 안내", async () => {
    const { ACTION_LIMITS, TOO_MANY_REQUESTS } =
      await import("@/lib/rate-limit");
    const { getMemberSession } = await import("@/lib/dal");
    const { unpublishPostAction } = await import("@/app/account/posts/actions");
    const { unpublishPost } = await import("@/lib/member-posts");
    vi.mocked(getMemberSession).mockResolvedValue({
      role: "member",
      userId: "write-limit",
      nickname: "n",
    } as never);
    vi.mocked(unpublishPost).mockClear();
    for (let i = 0; i < ACTION_LIMITS.postWrite.limit; i++)
      await unpublishPostAction("p1");
    expect(await unpublishPostAction("p1")).toEqual({
      ok: false,
      error: TOO_MANY_REQUESTS,
    });
    expect(
      await submitPost(
        undefined,
        formData({ intent: "draft", title: "t", content: "c", tags: "" }),
      ),
    ).toEqual({ error: TOO_MANY_REQUESTS });
    expect(unpublishPost).toHaveBeenCalledTimes(ACTION_LIMITS.postWrite.limit);
  });
});
