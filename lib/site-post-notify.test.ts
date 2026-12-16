// 블로그 새 글(관리자 글) 알림: 회원에게 알릴 방법이 없었다(팔로우 알림은 회원 글만, 관리자는 팔로우 대상이 아님).
// 처음 게시돼 회원이 볼 수 있게 된 관리자 글을, 어떤 경로로 게시됐든 정확히 한 번 알린다.
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeFeed, makeUser } from "@/lib/test-factories";

const { sendNotification } = vi.hoisted(() => ({ sendNotification: vi.fn() }));
vi.mock("web-push", () => ({ setVapidDetails: vi.fn(), sendNotification }));

type Db = (typeof import("@/lib/prisma"))["prisma"];
let m: typeof import("@/lib/notifications");
let prisma: Db;
let cleanup: () => Promise<void>;
let on: string;
let off: string;
let pending: string;

beforeAll(async () => {
  process.env.VAPID_PUBLIC_KEY = "pub";
  process.env.VAPID_PRIVATE_KEY = "priv";
  sendNotification.mockResolvedValue(undefined);
  const db = await setupTestDb();
  prisma = db.prisma as Db;
  cleanup = db.cleanup;
  m = await import("@/lib/notifications");
  on = (await makeUser(prisma, { nickname: "받는회원" })).id;
  off = (
    await makeUser(prisma, { nickname: "끈회원", notifyOnSitePost: false })
  ).id;
  pending = (
    await makeUser(prisma, { nickname: "대기회원", status: "pending" })
  ).id;
  await prisma.pushSubscription.create({
    data: {
      userId: on,
      endpoint: "https://fcm.googleapis.com/fcm/send/on",
      p256dh: "k",
      auth: "a",
    },
  });
});
afterAll(async () => {
  await cleanup();
});
beforeEach(async () => {
  await prisma.notification.deleteMany();
  await prisma.feed.deleteMany();
  sendNotification.mockClear();
});

const notes = (userId: string) =>
  prisma.notification.findMany({ where: { userId } });

describe("announceSitePosts", () => {
  test("게시된 관리자 글 → 설정 켠 승인 회원에게 인앱+푸시(글로 링크), 끈 회원·대기 회원 제외", async () => {
    const f = await makeFeed(prisma, {
      title: "새로 쓴 글",
      status: "published",
      visibility: "public",
    });
    expect(await m.announceSitePosts()).toBe(1);
    expect(await notes(on)).toMatchObject([
      { body: "새 글: '새로 쓴 글'", url: `/feed/${f.slug}` },
    ]);
    expect(await notes(off)).toHaveLength(0);
    expect(await notes(pending)).toHaveLength(0);
    const payloads = sendNotification.mock.calls.map((c) =>
      JSON.parse(c[1] as string),
    );
    expect(payloads).toEqual([
      expect.objectContaining({
        title: "블로그 새 글",
        body: "새 글: '새로 쓴 글'",
      }),
    ]);
    expect(
      (await prisma.feed.findUniqueOrThrow({ where: { id: f.id } }))
        .announcedAt,
    ).not.toBeNull();
  });

  test("알림을 만들다 실패하면 보냄 기록을 남기지 않아 다음 호출에서 다시(예전엔 기록부터 해 영영 누락)", async () => {
    const f = await makeFeed(prisma, { title: "재시도", status: "published" });
    const spy = vi
      .spyOn(prisma.notification, "createMany")
      .mockRejectedValueOnce(new Error("SQLITE_BUSY"));
    await expect(m.announceSitePosts()).rejects.toThrow("SQLITE_BUSY");
    spy.mockRestore();
    expect(
      (await prisma.feed.findUniqueOrThrow({ where: { id: f.id } }))
        .announcedAt,
    ).toBeNull();
    expect(await m.announceSitePosts()).toBe(1);
    expect(await notes(on)).toHaveLength(1);
  });

  test("한 번만 — 다시 불러도(수정·재게시) 알리지 않음", async () => {
    await makeFeed(prisma, { title: "한 번", status: "published" });
    await m.announceSitePosts();
    expect(await m.announceSitePosts()).toBe(0);
    expect(await notes(on)).toHaveLength(1);
  });

  test("동시에 여러 번 불려도 회원당 한 건(게시 경로가 겹쳐도)", async () => {
    await makeFeed(prisma, { title: "동시", status: "published" });
    await Promise.all([
      m.announceSitePosts(),
      m.announceSitePosts(),
      m.announceSitePosts(),
    ]);
    expect(await notes(on)).toHaveLength(1);
  });

  test("임시저장·예약 전·비공개·숨김·회원 글은 알리지 않음(나중에 볼 수 있게 되면 그때)", async () => {
    const draft = await makeFeed(prisma, { title: "초안", status: "draft" });
    await makeFeed(prisma, {
      title: "비공개",
      status: "published",
      visibility: "private",
    });
    await makeFeed(prisma, {
      title: "숨김",
      status: "published",
      hiddenAt: new Date(),
    });
    await makeFeed(prisma, {
      title: "회원 글",
      status: "published",
      authorId: on,
    });
    expect(await m.announceSitePosts()).toBe(0);
    await prisma.feed.update({
      where: { id: draft.id },
      data: { status: "published", publishedAt: new Date() },
    });
    expect(await m.announceSitePosts()).toBe(1);
    expect((await notes(on)).map((n) => n.body)).toEqual(["새 글: '초안'"]);
  });

  test("회원공개 글도 알림(받는 사람은 모두 볼 수 있는 승인 회원), 긴 제목은 줄임", async () => {
    await makeFeed(prisma, {
      title: "가".repeat(40),
      status: "published",
      visibility: "members",
    });
    await m.announceSitePosts();
    expect((await notes(on))[0].body).toBe(`새 글: '${"가".repeat(30)}…'`);
  });

  test("설정: 기본 켬, 끄고 저장하면 꺼짐", async () => {
    const u = (await makeUser(prisma)).id;
    expect((await m.getNotificationPrefs(u)).onSitePost).toBe(true);
    await m.setNotificationPrefs(u, {
      ...(await m.getNotificationPrefs(u)),
      onSitePost: false,
    });
    expect((await m.getNotificationPrefs(u)).onSitePost).toBe(false);
  });
});
