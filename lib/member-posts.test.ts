import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeUser } from "@/lib/test-factories";

// 팔로워 새 글 알림은 호출 시점만 확인(알림 생성 자체는 notifications 테스트에서).
const { notifyFollowersNewPost } = vi.hoisted(() => ({
  notifyFollowersNewPost: vi.fn(async () => {}),
}));
vi.mock("@/lib/notifications", () => ({ notifyFollowersNewPost }));

type M = typeof import("@/lib/member-posts");
type Prisma = (typeof import("@/lib/prisma"))["prisma"];
let m: M;
let prisma: Prisma;
let cleanup: () => Promise<void>;
let userId: string;
let otherId: string;

beforeAll(async () => {
  const db = await setupTestDb();
  cleanup = db.cleanup;
  prisma = db.prisma as Prisma;
  m = await import("@/lib/member-posts");
  userId = (await makeUser(prisma)).id;
  otherId = (await makeUser(prisma)).id;
});
afterAll(async () => {
  await cleanup();
});

describe("member-posts 임시저장", () => {
  test("임시저장은 최대 3개, 4번째는 거부", async () => {
    for (let i = 0; i < m.DRAFT_LIMIT; i++) {
      const r = await m.saveDraft(userId, {
        title: `초안${i}`,
        content: "본문",
      });
      expect(r.ok).toBe(true);
    }
    expect(await m.countMyDrafts(userId)).toBe(3);
    const over = await m.saveDraft(userId, { title: "초과", content: "본문" });
    expect(over.ok).toBe(false);
  });

  test("기존 임시저장 수정은 한도와 무관(본인 글)", async () => {
    const drafts = await m.listMyDrafts(userId);
    const r = await m.saveDraft(userId, {
      id: drafts[0].id,
      title: "수정됨",
      content: "수정 본문",
    });
    expect(r.ok).toBe(true);
    const got = await m.getMyPost(userId, drafts[0].id);
    expect(got?.title).toBe("수정됨");
  });

  test("타인 글은 수정 불가", async () => {
    const drafts = await m.listMyDrafts(userId);
    const r = await m.saveDraft(otherId, {
      id: drafts[0].id,
      title: "탈취",
      content: "x",
    });
    expect(r.ok).toBe(false);
    expect(await m.getMyPost(otherId, drafts[0].id)).toBeNull();
  });
});

describe("member-posts 게시", () => {
  test("임시저장 → 게시: status·publishedAt 기록, 임시저장 슬롯 반환", async () => {
    const before = await m.countMyDrafts(userId);
    const drafts = await m.listMyDrafts(userId);
    const r = await m.publishPost(userId, {
      id: drafts[0].id,
      title: "게시글",
      content: "본문",
    });
    expect(r.ok).toBe(true);
    const row = await prisma.feed.findFirst({ where: { id: drafts[0].id } });
    expect(row?.status).toBe("published");
    expect(row?.publishedAt).not.toBeNull();
    expect(await m.countMyDrafts(userId)).toBe(before - 1);
  });

  test("하루 게시 제한 초과 시 거부", async () => {
    const fresh = await makeUser(prisma);
    for (let i = 0; i < m.DAILY_PUBLISH_LIMIT; i++) {
      const r = await m.publishPost(fresh.id, {
        title: `글${i}`,
        content: "본문",
      });
      expect(r.ok).toBe(true);
    }
    const over = await m.publishPost(fresh.id, {
      title: "초과",
      content: "본문",
    });
    expect(over.ok).toBe(false);
  });

  test("이미 게시된 글 수정은 하루 제한과 무관", async () => {
    const fresh = await makeUser(prisma);
    // 한도까지 게시
    let last = "";
    for (let i = 0; i < m.DAILY_PUBLISH_LIMIT; i++) {
      const r = await m.publishPost(fresh.id, {
        title: `g${i}`,
        content: "본문",
      });
      if (r.ok) last = r.value.slug;
    }
    const post = await prisma.feed.findFirst({ where: { slug: last } });
    // 한도를 다 썼지만 기존 글 수정은 허용
    const r = await m.publishPost(fresh.id, {
      id: post!.id,
      title: "수정된 제목",
      content: "수정",
    });
    expect(r.ok).toBe(true);
  });

  test("게시 글 수정: 제목·본문이 바뀔 때만 editedAt 기록(태그만 변경은 제외)", async () => {
    const author = (await makeUser(prisma)).id;
    const r = await m.publishPost(author, { title: "원제", content: "원문" });
    if (!r.ok) throw new Error(r.error);
    const { id } = (await prisma.feed.findFirst({
      where: { slug: r.value.slug },
    }))!;

    await m.publishPost(author, {
      id,
      title: "원제",
      content: "원문",
      tags: "새태그",
    });
    expect((await prisma.feed.findUnique({ where: { id } }))?.editedAt).toBe(
      null,
    );

    await m.publishPost(author, { id, title: "원제", content: "고친 본문" });
    expect(
      (await prisma.feed.findUnique({ where: { id } }))?.editedAt,
    ).toBeInstanceOf(Date);
  });

  test("임시저장 → 게시 전환은 수정이 아니므로 editedAt 없음", async () => {
    const author = (await makeUser(prisma)).id;
    const d = await m.saveDraft(author, { title: "초안", content: "c" });
    if (!d.ok) throw new Error(d.error);
    await m.publishPost(author, {
      id: d.value.id,
      title: "바꾼 제목",
      content: "c",
    });
    expect(
      (await prisma.feed.findUnique({ where: { id: d.value.id } }))?.editedAt,
    ).toBeNull();
  });

  test("게시 글 slug는 회원공개·고유", async () => {
    const r = await m.publishPost(otherId, {
      title: "Hello World",
      content: "c",
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      const row = await prisma.feed.findFirst({
        where: { slug: r.value.slug },
      });
      expect(row?.visibility).toBe("members");
      expect(row?.authorId).toBe(otherId);
    }
  });

  test("listMemberPosts: 해당 작성자의 게시 회원글만(초안·타인 제외)", async () => {
    const author = (await makeUser(prisma)).id;
    await m.publishPost(author, { title: "공개글1", content: "c" });
    await m.saveDraft(author, { title: "내초안", content: "c" }); // 초안 제외
    await m.publishPost((await makeUser(prisma)).id, {
      title: "타인글",
      content: "c",
    }); // 타인 제외

    const { items: list, total } = await m.listMemberPosts(author);
    expect(list).toHaveLength(1);
    expect(total).toBe(1);
    expect(list[0].title).toBe("공개글1");
    expect(list[0]).toHaveProperty("slug");
    expect(list[0]).toHaveProperty("viewCount");
  });

  test("listMemberPosts: 한 번에 정해진 수만, 다음 쪽은 skip으로(프로필 더보기)", async () => {
    const author = (await makeUser(prisma)).id;
    for (let i = 0; i < 3; i++)
      await prisma.feed.create({
        data: {
          slug: `paged-${i}`,
          title: `쪽${i}`,
          content: "c",
          status: "published",
          visibility: "members",
          authorId: author,
          publishedAt: new Date(2026, 0, i + 1),
        },
      });
    const first = await m.listMemberPosts(author, 0, 2);
    expect(first.items.map((p) => p.title)).toEqual(["쪽2", "쪽1"]);
    expect([first.hasMore, first.total]).toEqual([true, 3]);
    const next = await m.listMemberPosts(author, 2, 2);
    expect(next.items.map((p) => p.title)).toEqual(["쪽0"]);
    expect(next.hasMore).toBe(false);
  });

  test("listMemberPosts: 신고로 가려진 글 제외", async () => {
    const author = (await makeUser(prisma)).id;
    await m.publishPost(author, { title: "숨길글", content: "c" });
    const row = await prisma.feed.findFirst({
      where: { authorId: author, title: "숨길글" },
    });
    await prisma.feed.update({
      where: { id: row!.id },
      data: { hiddenAt: new Date() },
    });
    const { items: list } = await m.listMemberPosts(author);
    expect(list.some((p) => p.title === "숨길글")).toBe(false);
  });
});

describe("member-posts 삭제", () => {
  test("본인 글만 삭제 가능", async () => {
    const r = await m.publishPost(userId, { title: "삭제대상", content: "c" });
    const row = await prisma.feed.findFirst({
      where: { authorId: userId, title: "삭제대상" },
    });
    expect(await m.deleteMyPost(otherId, row!.id)).toMatchObject({ ok: false });
    expect(await m.deleteMyPost(userId, row!.id)).toMatchObject({ ok: true });
    expect(await prisma.feed.findFirst({ where: { id: row!.id } })).toBeNull();
    void r;
  });
});

describe("팔로워 새 글 알림 시점", () => {
  test("바로 게시·임시저장→게시는 알림, 게시된 글 수정·임시저장은 알림 없음", async () => {
    const author = (await makeUser(prisma)).id;
    notifyFollowersNewPost.mockClear();

    const direct = await m.publishPost(author, { title: "바로", content: "c" });
    if (!direct.ok) throw new Error(direct.error);
    const directRow = await prisma.feed.findFirstOrThrow({
      where: { slug: direct.value.slug },
    });
    expect(notifyFollowersNewPost).toHaveBeenLastCalledWith(directRow.id);

    const draft = await m.saveDraft(author, { title: "초안", content: "c" });
    if (!draft.ok) throw new Error(draft.error);
    expect(notifyFollowersNewPost).toHaveBeenCalledTimes(1); // 임시저장은 알림 없음
    await m.publishPost(author, {
      id: draft.value.id,
      title: "초안",
      content: "c",
    });
    expect(notifyFollowersNewPost).toHaveBeenLastCalledWith(draft.value.id);
    expect(notifyFollowersNewPost).toHaveBeenCalledTimes(2);

    await m.publishPost(author, {
      id: directRow.id,
      title: "고침",
      content: "c2",
    });
    expect(notifyFollowersNewPost).toHaveBeenCalledTimes(2); // 수정은 알림 없음
  });

  test("알림이 실패해도 게시는 성공", async () => {
    const author = (await makeUser(prisma)).id;
    notifyFollowersNewPost.mockRejectedValueOnce(new Error("push down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await m.publishPost(author, { title: "실패해도", content: "c" });
    expect(r.ok).toBe(true);
    await new Promise((res) => setTimeout(res, 0));
    expect(err).toHaveBeenCalledWith("[notify:followed-post]", "push down");
    err.mockRestore();
  });
});

describe("게시·임시저장 한도 우회 방지", () => {
  const post = (uid: string, i: number) =>
    m.publishPost(uid, { title: `동시${i}`, content: "본문" });

  test("동시에 여러 번 게시해도 하루 한도까지만(팔로워 알림도 한도만큼)", async () => {
    const u = (await makeUser(prisma)).id;
    notifyFollowersNewPost.mockClear();
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) => post(u, i)),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(m.DAILY_PUBLISH_LIMIT);
    expect(
      await prisma.feed.count({ where: { authorId: u, status: "published" } }),
    ).toBe(m.DAILY_PUBLISH_LIMIT);
    expect(notifyFollowersNewPost).toHaveBeenCalledTimes(m.DAILY_PUBLISH_LIMIT);
  });

  test("게시한 글을 지워도 오늘 한도는 돌아오지 않음(지우고 다시 올리기로 무한 게시·알림 방지)", async () => {
    const u = (await makeUser(prisma)).id;
    for (let i = 0; i < m.DAILY_PUBLISH_LIMIT; i++) {
      const r = await post(u, i);
      if (!r.ok) throw new Error(r.error);
      const f = await prisma.feed.findUniqueOrThrow({
        where: { slug: r.value.slug },
      });
      expect((await m.deleteMyPost(u, f.id)).ok).toBe(true);
    }
    expect(await post(u, 99)).toMatchObject({ ok: false });
  });

  test("임시저장 → 게시도 같은 한도를 씀, 게시에 실패하면(저장 오류) 한도를 돌려줌", async () => {
    const u = (await makeUser(prisma)).id;
    for (let i = 0; i < m.DAILY_PUBLISH_LIMIT - 1; i++)
      expect((await post(u, i)).ok).toBe(true);
    const d = await m.saveDraft(u, { title: "초안", content: "본문" });
    if (!d.ok) throw new Error(d.error);
    // 게시 저장 단계가 실패 → 쓴 한도를 돌려받아 다시 시도할 수 있어야
    const spy = vi
      .spyOn(prisma.feed, "updateMany")
      .mockRejectedValueOnce(new Error("disk I/O"));
    await expect(
      m.publishPost(u, { id: d.value.id, title: "초안", content: "본문" }),
    ).rejects.toThrow("disk I/O");
    spy.mockRestore();
    expect(
      (
        await m.publishPost(u, {
          id: d.value.id,
          title: "초안",
          content: "본문",
        })
      ).ok,
    ).toBe(true);
    expect(await post(u, 100)).toMatchObject({ ok: false }); // 이제 한도 소진
  });

  test("동시에 여러 번 임시저장해도 최대 개수까지만", async () => {
    const u = (await makeUser(prisma)).id;
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        m.saveDraft(u, { title: `초안${i}`, content: "본문" }),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(m.DRAFT_LIMIT);
    expect(await m.countMyDrafts(u)).toBe(m.DRAFT_LIMIT);
  });
});

describe("게시·저장 경합(확인 후 쓰기)", () => {
  test("같은 임시저장을 동시에 두 번 게시: 자리 1개, 팔로워 알림 1번, 둘 다 같은 글 주소", async () => {
    const u = (await makeUser(prisma)).id;
    const d = await m.saveDraft(u, { title: "두번", content: "본문" });
    if (!d.ok) throw new Error(d.error);
    notifyFollowersNewPost.mockClear();
    const input = { id: d.value.id, title: "두번", content: "본문" };
    const [a, b] = await Promise.all([
      m.publishPost(u, input),
      m.publishPost(u, input),
    ]);
    expect(a).toMatchObject({ ok: true });
    expect(b).toEqual(a);
    expect(notifyFollowersNewPost).toHaveBeenCalledTimes(1);
    const quota = await prisma.publishQuota.findMany({ where: { userId: u } });
    expect(quota.reduce((n, q) => n + q.count, 0)).toBe(1);
  });

  test("게시 글 수정 중에 관리자가 숨기면 수정이 반영되지 않음", async () => {
    const u = (await makeUser(prisma)).id;
    const p = await m.publishPost(u, { title: "원본", content: "원본 본문" });
    if (!p.ok) throw new Error(p.error);
    const f = await prisma.feed.findUniqueOrThrow({
      where: { slug: p.value.slug },
    });
    const [r] = await Promise.all([
      m.publishPost(u, { id: f.id, title: "몰래 고침", content: "바뀐 본문" }),
      prisma.feed.update({
        where: { id: f.id },
        data: { hiddenAt: new Date() },
      }),
    ]);
    expect(r).toEqual({ ok: false, error: m.HIDDEN_POST_ERROR });
    const after = await prisma.feed.findUniqueOrThrow({ where: { id: f.id } });
    expect([after.title, after.content]).toEqual(["원본", "원본 본문"]);
  });

  test("임시저장 갱신 중에 숨겨져도 반영되지 않음", async () => {
    const u = (await makeUser(prisma)).id;
    const d = await m.saveDraft(u, { title: "초안", content: "초안 본문" });
    if (!d.ok) throw new Error(d.error);
    const [r] = await Promise.all([
      m.saveDraft(u, { id: d.value.id, title: "고침", content: "고친 본문" }),
      prisma.feed.update({
        where: { id: d.value.id },
        data: { hiddenAt: new Date() },
      }),
    ]);
    expect(r).toEqual({ ok: false, error: m.HIDDEN_POST_ERROR });
    const after = await prisma.feed.findUniqueOrThrow({
      where: { id: d.value.id },
    });
    expect(after.title).toBe("초안");
  });
});

describe("게시 취소(임시저장으로)", () => {
  const publish = async (uid: string, title: string) => {
    const r = await m.publishPost(uid, { title, content: "본문" });
    if (!r.ok) throw new Error(r.error);
    return prisma.feed.findUniqueOrThrow({ where: { slug: r.value.slug } });
  };

  test("게시 글 → 임시저장(회원에게 안 보임), 댓글은 남고, 다시 게시할 수 있다", async () => {
    const u = (await makeUser(prisma)).id;
    const f = await publish(u, "내렸다 올릴 글");
    await prisma.comment.create({
      data: { feedId: f.id, userId: otherId, content: "남을 댓글" },
    });
    expect(await m.unpublishPost(u, f.id)).toEqual({
      ok: true,
      value: { id: f.id },
    });
    const after = await prisma.feed.findUniqueOrThrow({ where: { id: f.id } });
    // 게시일은 남긴다(한 번 게시된 글 표시 — 다시 게시해도 원래 자리·날짜로)
    expect(after.status).toBe("draft");
    expect(after.publishedAt).toEqual(f.publishedAt);
    expect(await prisma.comment.count({ where: { feedId: f.id } })).toBe(1);
    const again = await m.publishPost(u, {
      id: f.id,
      title: "내렸다 올릴 글",
      content: "본문",
    });
    expect(again).toMatchObject({ ok: true });
  });

  test("남의 글·임시저장·신고로 가려진 글은 내릴 수 없음", async () => {
    const u = (await makeUser(prisma)).id;
    const f = await publish(u, "남이 못 내림");
    expect(await m.unpublishPost(otherId, f.id)).toMatchObject({ ok: false });
    const d = await m.saveDraft(u, { title: "이미 초안", content: "c" });
    if (!d.ok) throw new Error(d.error);
    expect(await m.unpublishPost(u, d.value.id)).toMatchObject({ ok: false });
    await prisma.feed.update({
      where: { id: f.id },
      data: { hiddenAt: new Date() },
    });
    expect(await m.unpublishPost(u, f.id)).toEqual({
      ok: false,
      error: m.HIDDEN_POST_ERROR,
    });
  });

  test("임시저장이 가득(최대 개수)이면 내릴 수 없음", async () => {
    const u = (await makeUser(prisma)).id;
    const f = await publish(u, "자리 없음");
    for (let i = 0; i < m.DRAFT_LIMIT; i++)
      await m.saveDraft(u, { title: `초안${i}`, content: "c" });
    const r = await m.unpublishPost(u, f.id);
    expect(r.ok).toBe(false);
    expect(
      (await prisma.feed.findUniqueOrThrow({ where: { id: f.id } })).status,
    ).toBe("published");
  });
});

describe("회원 글 이미지는 본인 업로드만", () => {
  test("다른 사이트 이미지가 있으면 게시·임시저장 모두 거부(이유 안내), 저장하지 않음", async () => {
    const u = (await makeUser(prisma)).id;
    const md = "본문\n\n![추적](https://evil.example/t.png)";
    const { MEMBER_IMAGE_ERROR } = await import("@/lib/member-images");
    expect(await m.publishPost(u, { title: "외부 그림", content: md })).toEqual(
      {
        ok: false,
        error: MEMBER_IMAGE_ERROR,
      },
    );
    expect(
      await m.saveDraft(u, { title: "외부 그림 초안", content: md }),
    ).toEqual({
      ok: false,
      error: MEMBER_IMAGE_ERROR,
    });
    expect(await prisma.feed.count({ where: { authorId: u } })).toBe(0);
  });
});

describe("게시 취소 뒤 다시 게시 — 수정 표시·순서", () => {
  test("본문을 바꿔 다시 게시하면 원래 게시일 그대로 + 수정 표시(맨 위로 새 글처럼 올라가지 않음)", async () => {
    const u = (await makeUser(prisma)).id;
    const r = await m.publishPost(u, {
      title: "원래 제목",
      content: "원래 본문",
    });
    if (!r.ok) throw new Error(r.error);
    // 게시일을 하루 전으로 — 게시와 수정이 같은 밀리초에 끝나면 "수정 시각 > 게시일"이 우연히 같아져 흔들렸다.
    const f = await prisma.feed.update({
      where: { slug: r.value.slug },
      data: { publishedAt: new Date(Date.now() - 86_400_000) },
    });
    await m.unpublishPost(u, f.id);
    // 임시저장으로 본문을 바꾼 뒤 그대로 게시
    await m.saveDraft(u, {
      id: f.id,
      title: "원래 제목",
      content: "몰래 바꾼 본문",
    });
    await m.publishPost(u, {
      id: f.id,
      title: "원래 제목",
      content: "몰래 바꾼 본문",
    });
    const after = await prisma.feed.findUniqueOrThrow({ where: { id: f.id } });
    expect(after.publishedAt).toEqual(f.publishedAt);
    expect(after.editedAt).not.toBeNull();
    expect(after.editedAt!.getTime()).toBeGreaterThan(
      after.publishedAt!.getTime(),
    );
  });

  test("바꾸지 않고 다시 게시하면 수정 표시 없음, 처음 게시하는 임시저장은 지금 시각으로 게시", async () => {
    const u = (await makeUser(prisma)).id;
    const r = await m.publishPost(u, {
      title: "그대로",
      content: "그대로 본문",
    });
    if (!r.ok) throw new Error(r.error);
    const f = await prisma.feed.findUniqueOrThrow({
      where: { slug: r.value.slug },
    });
    await m.unpublishPost(u, f.id);
    await m.publishPost(u, {
      id: f.id,
      title: "그대로",
      content: "그대로 본문",
    });
    expect(
      (await prisma.feed.findUniqueOrThrow({ where: { id: f.id } })).editedAt,
    ).toBeNull();
    const d = await m.saveDraft(u, { title: "첫 게시", content: "c" });
    if (!d.ok) throw new Error(d.error);
    const before = Date.now();
    await m.publishPost(u, { id: d.value.id, title: "첫 게시", content: "c" });
    const fresh = await prisma.feed.findUniqueOrThrow({
      where: { id: d.value.id },
    });
    expect(fresh.publishedAt!.getTime()).toBeGreaterThanOrEqual(before - 5);
    expect(fresh.editedAt).toBeNull();
  });
});
