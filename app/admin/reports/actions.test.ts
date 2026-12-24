// @vitest-environment node
// 신고 처리 액션: 대상·글 주소는 DB 값으로(클라이언트 인자 불신), 숨김·해제 시 회원 작성자에게 알림.
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/public-cache", () => ({ clearPublicCaches: vi.fn() }));
vi.mock("@/lib/dal", () => ({ verifySession: vi.fn() }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
vi.mock("@/lib/events", () => ({ publishReports: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/notifications", () => ({
  notifyContentModeration: vi.fn(),
  notifyReportersResult: vi.fn(),
  notifyProfileReset: vi.fn(),
}));
vi.mock("@/lib/uploads", () => ({
  deleteOwnedUpload: vi.fn(async () => true),
}));
vi.mock("@/lib/reports", () => ({
  hideTarget: vi.fn(),
  unhideTarget: vi.fn(),
  dismissReports: vi.fn(async () => [] as string[]),
  countPendingReportTargets: vi.fn(async () => 0),
  findReportTarget: vi.fn(),
  resetReportedProfile: vi.fn(),
}));

import {
  dismissReportsAction,
  hideTargetAction,
  unhideTargetAction,
} from "@/app/admin/reports/actions";
import { hideTarget, unhideTarget, findReportTarget } from "@/lib/reports";
import { notifyContentModeration } from "@/lib/notifications";
import { revalidatePath } from "next/cache";

const info = (over = {}) => ({
  targetType: "comment" as const,
  targetId: "c1",
  slug: "real-slug",
  authorId: "u1",
  preview: "",
  authorNickname: "작성자",
  ...over,
});

beforeEach(() => vi.clearAllMocks());

describe("신고 처리 액션", () => {
  test("숨김: DB의 글 주소로 화면 갱신 + 작성자에게 알림", async () => {
    vi.mocked(hideTarget).mockResolvedValue({ ...info(), reporterIds: [] });
    await hideTargetAction("comment", "c1");
    expect(revalidatePath).toHaveBeenCalledWith("/feed/real-slug");
    expect(notifyContentModeration).toHaveBeenCalledWith({
      userId: "u1",
      targetType: "comment",
      targetId: "c1",
      slug: "real-slug",
      hidden: true,
    });
  });

  test("숨김 해제: 다시 공개 알림", async () => {
    vi.mocked(unhideTarget).mockResolvedValue(
      info({ targetType: "feed", targetId: "f1" }),
    );
    await unhideTargetAction("feed", "f1");
    expect(notifyContentModeration).toHaveBeenCalledWith(
      expect.objectContaining({ targetType: "feed", hidden: false }),
    );
  });

  test("작성자가 회원이 아니면(관리자·탈퇴) 알리지 않음, 없는 대상·잘못된 종류는 무시", async () => {
    vi.mocked(hideTarget).mockResolvedValue({
      ...info({ authorId: null }),
      reporterIds: [],
    });
    await hideTargetAction("comment", "c1");
    vi.mocked(hideTarget).mockResolvedValue(null);
    await hideTargetAction("comment", "nope");
    await hideTargetAction("user", "x");
    expect(notifyContentModeration).not.toHaveBeenCalled();
    expect(hideTarget).toHaveBeenCalledTimes(2);
  });

  test("기각: 알림 없음, 화면 갱신은 DB 주소로", async () => {
    vi.mocked(findReportTarget).mockResolvedValue(info());
    await dismissReportsAction("comment", "c1");
    expect(notifyContentModeration).not.toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith("/feed/real-slug");
  });
});

describe("신고자에게 처리 결과", () => {
  test("숨김·기각하면 이번에 처리한 신고의 신고자에게 결과 알림, 처리한 신고가 없으면 보내지 않음", async () => {
    const { notifyReportersResult } = await import("@/lib/notifications");
    const { dismissReports } = await import("@/lib/reports");
    vi.mocked(hideTarget).mockResolvedValueOnce({
      ...info(),
      reporterIds: ["r1", "r2"],
    });
    await hideTargetAction("comment", "c1");
    expect(notifyReportersResult).toHaveBeenLastCalledWith({
      reporterIds: ["r1", "r2"],
      targetType: "comment",
      hidden: true,
    });
    vi.mocked(findReportTarget).mockResolvedValueOnce(
      info({ targetType: "feed", targetId: "f1" }),
    );
    vi.mocked(dismissReports).mockResolvedValueOnce(["r3"]);
    await dismissReportsAction("feed", "f1");
    expect(notifyReportersResult).toHaveBeenLastCalledWith({
      reporterIds: ["r3"],
      targetType: "feed",
      hidden: false,
    });
    vi.mocked(notifyReportersResult).mockClear();
    vi.mocked(hideTarget).mockResolvedValueOnce({ ...info(), reporterIds: [] });
    await hideTargetAction("comment", "c1");
    vi.mocked(dismissReports).mockResolvedValueOnce([]);
    await dismissReportsAction("comment", "c1");
    expect(notifyReportersResult).not.toHaveBeenCalled();
  });

  test("결과 알림이 실패해도 처리(숨김)는 그대로 끝난다", async () => {
    const { notifyReportersResult } = await import("@/lib/notifications");
    vi.mocked(notifyReportersResult).mockRejectedValueOnce(
      new Error("db busy"),
    );
    vi.mocked(hideTarget).mockResolvedValueOnce({
      ...info(),
      reporterIds: ["r1"],
    });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(hideTargetAction("comment", "c1")).resolves.toBeUndefined();
    err.mockRestore();
  });
});

describe("프로필 신고 처리", () => {
  test("프로필 초기화: 감사 기록 + 옛 아바타 파일 정리 + 회원·신고자 알림", async () => {
    const { resetProfileAction } = await import("@/app/admin/reports/actions");
    const { resetReportedProfile } = await import("@/lib/reports");
    const { notifyProfileReset, notifyReportersResult } =
      await import("@/lib/notifications");
    const { deleteOwnedUpload } = await import("@/lib/uploads");
    const { logAudit } = await import("@/lib/audit");
    vi.mocked(resetReportedProfile).mockResolvedValueOnce({
      reporterIds: ["r1"],
      oldAvatarUrl: "/uploads/a.png",
      oldNickname: "나쁜닉",
    });
    await resetProfileAction("u9");
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "report.profile-reset",
        targetId: "u9",
      }),
    );
    expect(deleteOwnedUpload).toHaveBeenCalledWith(
      "/uploads/a.png",
      "u9",
      "avatar",
    );
    expect(notifyProfileReset).toHaveBeenCalledWith("u9");
    expect(notifyReportersResult).toHaveBeenCalledWith({
      reporterIds: ["r1"],
      targetType: "user",
      hidden: true,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/u/u9");
  });

  test("없는 회원이면 아무것도 하지 않음, 프로필은 숨김 대상이 아님", async () => {
    const { resetProfileAction } = await import("@/app/admin/reports/actions");
    const { resetReportedProfile } = await import("@/lib/reports");
    const { logAudit } = await import("@/lib/audit");
    vi.mocked(resetReportedProfile).mockResolvedValueOnce(null);
    await resetProfileAction("nope");
    expect(logAudit).not.toHaveBeenCalled();
    await hideTargetAction("user", "u9");
    expect(hideTarget).not.toHaveBeenCalled();
  });
});

describe("신고 처리와 공개 캐시", () => {
  test("글을 가리거나 되살리면 RSS·sitemap 캐시도 비운다(공개로 바뀐 회원 글이 캐시에 남지 않게)", async () => {
    const { clearPublicCaches } = await import("@/lib/public-cache");
    vi.mocked(hideTarget).mockResolvedValueOnce({
      ...info({ targetType: "feed", targetId: "f1" }),
      reporterIds: [],
    });
    await hideTargetAction("feed", "f1");
    expect(clearPublicCaches).toHaveBeenCalledTimes(1);
    vi.mocked(unhideTarget).mockResolvedValueOnce(
      info({ targetType: "feed", targetId: "f1" }),
    );
    await unhideTargetAction("feed", "f1");
    expect(clearPublicCaches).toHaveBeenCalledTimes(2);
  });
});
