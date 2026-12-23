// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/dal", () => ({ verifySession: vi.fn() }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/public-cache", () => ({ clearPublicCaches: vi.fn() }));
vi.mock("@/lib/admin-tags", () => ({
  renameTag: vi.fn(async () => ({ ok: true })),
  mergeTag: vi.fn(async () => ({
    ok: true,
    value: { moved: 3, into: "대상" },
  })),
  deleteTag: vi.fn(async () => ({
    ok: true,
    value: { name: "태그", feeds: 2 },
  })),
  deleteUnusedTags: vi.fn(async () => 4),
}));

import {
  deleteTagAction,
  deleteUnusedTagsAction,
  mergeTagAction,
  renameTagAction,
} from "@/app/admin/tags/actions";
import { verifySession } from "@/lib/dal";
import { logAudit } from "@/lib/audit";
import { revalidatePath } from "next/cache";
import { clearPublicCaches } from "@/lib/public-cache";
import { mergeTag, renameTag } from "@/lib/admin-tags";
import { formData } from "@/test/helpers";

beforeEach(() => vi.clearAllMocks());

describe("태그 관리 액션", () => {
  test("이름 변경: 관리자 확인 → 변경 + 감사 로그 + 공개 화면·RSS 갱신", async () => {
    expect(
      await renameTagAction(undefined, formData({ id: "t1", name: "새 이름" })),
    ).toEqual({ done: true });
    expect(verifySession).toHaveBeenCalled();
    expect(renameTag).toHaveBeenCalledWith("t1", "새 이름");
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "tag.rename",
        targetType: "tag",
        targetId: "t1",
      }),
    );
    expect(revalidatePath).toHaveBeenCalledWith("/feed", "layout");
    expect(clearPublicCaches).toHaveBeenCalled();
  });

  test("실패는 필드 오류로(감사 로그·갱신 없음)", async () => {
    vi.mocked(renameTag).mockResolvedValueOnce({
      ok: false,
      error: "이미 있는 태그입니다.",
    });
    expect(
      await renameTagAction(undefined, formData({ id: "t1", name: "x" })),
    ).toEqual({
      errors: { name: ["이미 있는 태그입니다."] },
      values: { name: "x" },
    });
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("합치기: 대상 이름으로, 결과 요약 감사 로그", async () => {
    expect(
      await mergeTagAction(undefined, formData({ id: "t1", target: "대상" })),
    ).toEqual({ done: true });
    expect(mergeTag).toHaveBeenCalledWith("t1", "대상");
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "tag.merge",
        summary: expect.stringContaining("대상"),
      }),
    );
  });

  test("삭제·미사용 정리", async () => {
    await deleteTagAction("t9");
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "tag.delete", targetId: "t9" }),
    );
    expect(await deleteUnusedTagsAction(undefined)).toEqual({
      done: true,
      deleted: 4,
    });
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "tag.cleanup" }),
    );
  });
});
