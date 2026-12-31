import { vi } from "vitest";
vi.mock("@/lib/dal", () => ({ verifySession: vi.fn() }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { formData } from "@/test/helpers";

type Actions = typeof import("@/app/admin/feed-actions");
let updateFeed: Actions["updateFeed"];
let createFeed: Actions["createFeed"];
let publishNowAction: Actions["publishNowAction"];
let cancelScheduleAction: Actions["cancelScheduleAction"];
let pinFeedAction: Actions["pinFeedAction"];
let prisma: Awaited<ReturnType<typeof setupTestDb>>["prisma"];
let cleanup: () => Promise<void>;

beforeAll(async () => {
  const db = await setupTestDb();
  cleanup = db.cleanup;
  prisma = db.prisma;
  ({
    updateFeed,
    createFeed,
    publishNowAction,
    cancelScheduleAction,
    pinFeedAction,
  } = await import("@/app/admin/feed-actions"));
});
afterAll(async () => {
  await cleanup();
});

const base = {
  title: "원제",
  slug: "edit-me",
  summary: "요약",
  content: "원문",
  visibility: "public",
};

// 저장 성공 시 redirect("/admin")가 throw → 정상 경로로 간주.
async function save(id: string, patch: Record<string, string>) {
  await expect(
    updateFeed(id, {}, formData({ ...base, ...patch })),
  ).rejects.toThrow("NEXT_REDIRECT");
  return prisma.feed.findUniqueOrThrow({ where: { id } });
}

describe("updateFeed — editedAt", () => {
  test("게시 글: 공개범위만 바꾸면 미기록, 본문이 바뀌면 기록", async () => {
    const { id } = await prisma.feed.create({
      data: { ...base, status: "published" },
    });
    expect((await save(id, { visibility: "members" })).editedAt).toBeNull();
    expect((await save(id, { content: "고친 본문" })).editedAt).toBeInstanceOf(
      Date,
    );
  });

  test("초안(예약 글 등) 편집은 수정으로 보지 않음", async () => {
    const { id } = await prisma.feed.create({
      data: { ...base, slug: "draft-edit", status: "draft" },
    });
    expect(
      (await save(id, { slug: "draft-edit", content: "고친 본문" })).editedAt,
    ).toBeNull();
  });
});

describe("수정 이력(리비전)", () => {
  test("updateFeed: 본문이 바뀐 저장만 직전 버전을 이력으로, 공개범위만 바꾸면 이력 없음", async () => {
    const { id } = await prisma.feed.create({
      data: { ...base, slug: "rev-save", status: "published" },
    });
    await save(id, { slug: "rev-save", visibility: "members" });
    expect(await prisma.feedRevision.count({ where: { feedId: id } })).toBe(0);

    await save(id, { slug: "rev-save", content: "새 본문" });
    const revs = await prisma.feedRevision.findMany({ where: { feedId: id } });
    expect(revs).toHaveLength(1);
    expect(revs[0]).toMatchObject({ title: "원제", content: "원문" });
  });

  test("restoreRevisionAction: 되돌린 뒤 감사 로그 + 이력 화면으로 이동", async () => {
    const { restoreRevisionAction } = await import("@/app/admin/feed-actions");
    const { logAudit } = await import("@/lib/audit");
    const { redirect } = await import("next/navigation");
    const { id } = await prisma.feed.create({
      data: { ...base, slug: "rev-restore", status: "published" },
    });
    const rev = await prisma.feedRevision.create({
      data: { feedId: id, title: "옛 제목", content: "옛 본문" },
    });
    await expect(restoreRevisionAction(rev.id)).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(redirect).toHaveBeenLastCalledWith(
      `/admin/${id}/revisions?restored=1`,
    );
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "feed.restore", targetId: id }),
    );
    expect(
      (await prisma.feed.findUniqueOrThrow({ where: { id } })).content,
    ).toBe("옛 본문");
  });
});

describe("실패 응답의 제출값(입력 유지)", () => {
  test("검증 실패 시 제출값을 그대로 돌려줌(폼 초기화 후 다시 채우기용)", async () => {
    const { id } = await prisma.feed.create({
      data: { ...base, slug: "keep-values", status: "published" },
    });
    const res = await updateFeed(
      id,
      {},
      formData({ ...base, slug: "BAD SLUG", content: "긴 본문" }),
    );
    expect(res?.errors?.slug?.length).toBeGreaterThan(0);
    expect(res?.values).toMatchObject({
      title: "원제",
      slug: "BAD SLUG",
      content: "긴 본문",
      visibility: "public",
    });
  });
});

describe("예약 발행 수정·취소", () => {
  const FUTURE = "2099-01-02T09:30"; // KST
  const FUTURE_UTC = "2099-01-02T00:30:00.000Z";
  let n = 0;
  async function scheduled(extra: object = {}) {
    n += 1;
    return prisma.feed.create({
      data: {
        ...base,
        slug: `sched-${n}`,
        status: "draft",
        scheduledAt: new Date("2098-05-05T00:00:00Z"),
        ...extra,
      },
    });
  }

  test("예약 시각 변경(미래) → scheduledAt 갱신, 초안 유지", async () => {
    const f = await scheduled();
    const row = await save(f.id, {
      slug: f.slug,
      release: "schedule",
      scheduledAt: FUTURE,
    });
    expect(row.status).toBe("draft");
    expect(row.scheduledAt?.toISOString()).toBe(FUTURE_UTC);
    expect(row.publishedAt).toBeNull();
  });

  test("과거 시각으로 변경 → 필드 오류, 아무것도 바뀌지 않음(본문 포함)", async () => {
    const f = await scheduled();
    const res = await updateFeed(
      f.id,
      {},
      formData({
        ...base,
        slug: f.slug,
        content: "바뀐 본문",
        release: "schedule",
        scheduledAt: "2020-01-01T09:00",
      }),
    );
    expect(res?.errors?.scheduledAt).toEqual(["예약 시각은 미래여야 합니다."]);
    const row = await prisma.feed.findUniqueOrThrow({ where: { id: f.id } });
    expect(row.content).toBe("원문");
    expect(row.scheduledAt?.toISOString()).toBe("2098-05-05T00:00:00.000Z");
  });

  test("예약 취소(초안 보관) → scheduledAt 비움, 게시 안 됨", async () => {
    const f = await scheduled();
    const row = await save(f.id, { slug: f.slug, release: "draft" });
    expect(row.status).toBe("draft");
    expect(row.scheduledAt).toBeNull();
  });

  test("저장하면서 바로 게시 → published + publishedAt", async () => {
    const f = await scheduled();
    const row = await save(f.id, { slug: f.slug, release: "now" });
    expect(row.status).toBe("published");
    expect(row.publishedAt).not.toBeNull();
    expect(row.scheduledAt).toBeNull();
  });

  test("초안(예약 없음)을 다시 예약", async () => {
    const f = await scheduled({ scheduledAt: null });
    const row = await save(f.id, {
      slug: f.slug,
      release: "schedule",
      scheduledAt: FUTURE,
    });
    expect(row.scheduledAt?.toISOString()).toBe(FUTURE_UTC);
  });

  test("이미 게시된 글(폼을 연 사이 예약 발행됨 포함)은 발행 선택을 무시", async () => {
    const f = await prisma.feed.create({
      data: { ...base, slug: "sched-pub", status: "published" },
    });
    const row = await save(f.id, { slug: f.slug, release: "draft" });
    expect(row.status).toBe("published");
  });

  test("회원 글은 발행 선택을 무시(예약은 관리자 글 전용)", async () => {
    const u = await prisma.user.create({
      data: { email: "sched-m@x.com", nickname: "예약회원", passwordHash: "-" },
    });
    const f = await scheduled({ authorId: u.id, scheduledAt: null });
    const row = await save(f.id, { slug: f.slug, release: "now" });
    expect(row.status).toBe("draft");
  });

  test("목록의 예약 취소: 예약된 관리자 글만 초안으로", async () => {
    const f = await scheduled();
    await cancelScheduleAction(formData({ id: f.id }));
    const row = await prisma.feed.findUniqueOrThrow({ where: { id: f.id } });
    expect(row.status).toBe("draft");
    expect(row.scheduledAt).toBeNull();
    const pub = await prisma.feed.create({
      data: { ...base, slug: "sched-pub2", status: "published" },
    });
    await cancelScheduleAction(formData({ id: pub.id }));
    expect(
      (await prisma.feed.findUniqueOrThrow({ where: { id: pub.id } })).status,
    ).toBe("published");
  });

  test("지금 게시: 예약 없는 관리자 초안도 게시", async () => {
    const f = await scheduled({ scheduledAt: null });
    await publishNowAction(formData({ id: f.id }));
    const row = await prisma.feed.findUniqueOrThrow({ where: { id: f.id } });
    expect(row.status).toBe("published");
    expect(row.publishedAt).not.toBeNull();
  });
});

describe("글 저장은 한 번에(태그·시리즈 포함), 오류는 원인대로", () => {
  test("작성: 시리즈 연결이 실패하면 글도 만들어지지 않고(롤백) '저장 실패' 안내 + 원인 로그 — 예전엔 글은 남고 'slug 중복'이라 안내", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await createFeed(
      {},
      formData({
        ...base,
        slug: "atomic-create",
        tags: "원자,태그",
        seriesId: "없는-시리즈",
      }),
    );
    expect(res?.error).toBe(
      "저장 중 문제가 발생했어요. 잠시 후 다시 시도해 주세요.",
    );
    expect(res?.errors?.slug).toBeUndefined();
    expect(
      await prisma.feed.findUnique({ where: { slug: "atomic-create" } }),
    ).toBeNull();
    expect(err).toHaveBeenCalledWith("[admin:feed-save]", expect.any(String));
    err.mockRestore();
  });

  test("작성: 진짜 slug 중복이면 slug 칸에 안내", async () => {
    await prisma.feed.create({ data: { ...base, slug: "taken-slug" } });
    const res = await createFeed({}, formData({ ...base, slug: "taken-slug" }));
    expect(res?.errors?.slug).toEqual(["이미 사용 중인 slug입니다."]);
  });

  test("작성: 태그·시리즈 포함 정상 저장", async () => {
    const s = await prisma.series.create({
      data: { slug: "atomic-s", title: "시리즈" },
    });
    await expect(
      createFeed(
        {},
        formData({ ...base, slug: "atomic-ok", tags: "가,나", seriesId: s.id }),
      ),
    ).rejects.toThrow("NEXT_REDIRECT");
    const f = await prisma.feed.findUniqueOrThrow({
      where: { slug: "atomic-ok" },
      include: { feedTags: true },
    });
    expect(f.feedTags).toHaveLength(2);
    expect(f.seriesId).toBe(s.id);
  });

  test("수정: 시리즈 연결이 실패하면 제목·본문 수정도 저장되지 않음", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const f = await prisma.feed.create({
      data: { ...base, slug: "atomic-edit", status: "published" },
    });
    const res = await updateFeed(
      f.id,
      {},
      formData({
        ...base,
        slug: "atomic-edit",
        title: "바뀐 제목",
        seriesId: "없는-시리즈",
      }),
    );
    expect(res?.error).toBe(
      "저장 중 문제가 발생했어요. 잠시 후 다시 시도해 주세요.",
    );
    expect(
      (await prisma.feed.findUniqueOrThrow({ where: { id: f.id } })).title,
    ).toBe("원제");
    err.mockRestore();
  });
});

describe("관리자 게시 → 블로그 새 글 알림(한 번)", () => {
  // 알림은 게시를 막지 않게 뒤에서 보낸다 — 시간을 재며 기다리지 않고, 알림 사슬(앞 실행이 끝난 뒤 도는)에 하나를
  // 더 걸어 앞의 것이 끝날 때까지 기다린다(느린 CI에서 100ms로 모자라 흔들리던 것).
  const settle = async () => {
    const { announceSitePosts } = await import("@/lib/notifications");
    await announceSitePosts();
  };
  const bodies = async (userId: string) =>
    (await prisma.notification.findMany({ where: { userId } })).map(
      (n) => n.body,
    );

  test("바로 게시·지금 게시는 알림, 수정해도 다시 안 감, 임시저장은 안 감", async () => {
    const { makeUser } = await import("@/lib/test-factories");
    const reader = (await makeUser(prisma, { nickname: "독자" })).id;
    await createFeed(
      {},
      formData({
        ...base,
        slug: "announce-now",
        title: "바로 올린 글",
        status: "published",
      }),
    ).catch(() => {}); // redirect
    await settle();
    expect(await bodies(reader)).toContain("새 글: '바로 올린 글'");

    const draft = await prisma.feed.create({
      data: {
        slug: "announce-later",
        title: "나중 글",
        content: "c",
        status: "draft",
        visibility: "public",
      },
    });
    await settle();
    expect(await bodies(reader)).not.toContain("새 글: '나중 글'");
    await publishNowAction(formData({ id: draft.id }));
    await settle();
    expect(await bodies(reader)).toContain("새 글: '나중 글'");

    const posted = await prisma.feed.findUniqueOrThrow({
      where: { slug: "announce-now" },
    });
    await updateFeed(
      posted.id,
      {},
      formData({
        ...base,
        slug: "announce-now",
        title: "바로 올린 글(수정)",
        status: "published",
      }),
    ).catch(() => {});
    await settle();
    expect(
      (await bodies(reader)).filter((b) => b.startsWith("새 글: '바로 올린")),
    ).toHaveLength(1);
  });
});

describe("글 주소 변경 → 옛 주소 보존", () => {
  test("관리자가 게시된 글의 주소를 바꾸면 옛 주소가 새 주소로 이어짐", async () => {
    const f = await prisma.feed.create({
      data: {
        slug: "old-addr",
        title: "주소 바꿀 글",
        content: "c",
        status: "published",
        visibility: "public",
      },
    });
    await updateFeed(
      f.id,
      {},
      formData({
        ...base,
        slug: "new-addr",
        title: "주소 바꿀 글",
        status: "published",
      }),
    ).catch(() => {}); // redirect
    const { resolveSlugAlias } = await import("@/lib/feed-slugs");
    expect(await resolveSlugAlias("old-addr")).toBe("new-addr");
  });
});

describe("상단 고정 액션", () => {
  test("관리자 글 목록에서 고정·해제(감사 기록), 결과는 다음 화면에", async () => {
    const f = await prisma.feed.create({
      data: {
        slug: "pin-act",
        title: "고정할 글",
        content: "c",
        visibility: "public",
      },
    });
    await pinFeedAction(formData({ id: f.id, pin: "1" }));
    expect(
      (await prisma.feed.findUniqueOrThrow({ where: { id: f.id } })).pinnedAt,
    ).toBeInstanceOf(Date);
    const { logAudit } = await import("@/lib/audit");
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "feed.pin",
        targetId: f.id,
        summary: expect.stringContaining("고정할 글"),
      }),
    );
    await pinFeedAction(formData({ id: f.id, pin: "0" }));
    expect(
      (await prisma.feed.findUniqueOrThrow({ where: { id: f.id } })).pinnedAt,
    ).toBeNull();
  });
});
