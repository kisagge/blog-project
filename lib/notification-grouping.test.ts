// 알림 묶기: 읽지 않은 같은 종류·같은 대상의 알림은 한 항목으로 합친다(목록·배지가 쌓이지 않게).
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

type Prisma = (typeof import("@/lib/prisma"))["prisma"];
let m: typeof import("@/lib/notifications");
let prisma: Prisma;
let cleanup: () => Promise<void>;
let owner: { id: string };
let x: { id: string; nickname: string };
let y: { id: string; nickname: string };
let z: { id: string; nickname: string };

beforeAll(async () => {
  process.env.VAPID_PUBLIC_KEY = "pub";
  process.env.VAPID_PRIVATE_KEY = "priv";
  sendNotification.mockResolvedValue(undefined);
  const db = await setupTestDb();
  cleanup = db.cleanup;
  prisma = db.prisma as Prisma;
  m = await import("@/lib/notifications");
  owner = await makeUser(prisma, { nickname: "주인" });
  x = await makeUser(prisma, { nickname: "엑스" });
  y = await makeUser(prisma, { nickname: "와이" });
  z = await makeUser(prisma, { nickname: "제트" });
  await prisma.pushSubscription.create({
    data: {
      userId: owner.id,
      endpoint: "https://fcm.googleapis.com/fcm/send/owner",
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
  sendNotification.mockClear();
});

const list = () =>
  prisma.notification.findMany({
    where: { userId: owner.id },
    orderBy: { createdAt: "desc" },
  });

async function commentOn(
  feed: { id: string; slug: string },
  from: { id: string; nickname: string },
  n: number,
) {
  await m.notifyFeedComment({
    feedId: feed.id,
    commentId: `c-${n}`,
    slug: feed.slug,
    fromUserId: from.id,
    fromNickname: from.nickname,
  });
}

describe("내 글 댓글 알림 묶기", () => {
  test("여러 회원의 댓글 → 한 항목 '마지막 회원 외 N명', 링크는 가장 최근 댓글, 미읽음 1", async () => {
    const feed = await makeFeed(prisma, {
      authorId: owner.id,
      title: "묶을 글",
    });
    await commentOn(feed, x, 1);
    await commentOn(feed, y, 2);
    await commentOn(feed, z, 3);
    const rows = await list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      body: "제트님 외 2명이 '묶을 글'에 댓글을 남겼습니다.",
      url: `/feed/${feed.slug}?c=c-3`,
      count: 3,
    });
    expect(await m.countUnread(owner.id)).toBe(1);
  });

  test("한 회원이 여러 번 → '댓글 N개'", async () => {
    const feed = await makeFeed(prisma, {
      authorId: owner.id,
      title: "한 사람",
    });
    for (const n of [1, 2, 3]) await commentOn(feed, x, n);
    expect((await list())[0].body).toBe(
      "엑스님이 '한 사람'에 댓글 3개를 남겼습니다.",
    );
  });

  test("하나면 지금과 같은 문구", async () => {
    const feed = await makeFeed(prisma, { authorId: owner.id, title: "하나" });
    await commentOn(feed, x, 1);
    expect((await list())[0].body).toBe("엑스님이 '하나'에 댓글을 남겼습니다.");
  });

  test("읽은 뒤 온 댓글은 새 항목(읽은 항목은 그대로)", async () => {
    const feed = await makeFeed(prisma, { authorId: owner.id, title: "읽음" });
    await commentOn(feed, x, 1);
    await commentOn(feed, y, 2);
    await m.markAllRead(owner.id);
    await commentOn(feed, z, 3);
    const rows = await list();
    expect(rows.map((r) => r.body)).toEqual([
      "제트님이 '읽음'에 댓글을 남겼습니다.",
      "와이님 외 1명이 '읽음'에 댓글을 남겼습니다.",
    ]);
    expect(await m.countUnread(owner.id)).toBe(1);
  });

  test("다른 글의 댓글은 따로, 갱신된 항목은 목록 맨 위로", async () => {
    const a = await makeFeed(prisma, { authorId: owner.id, title: "가" });
    const b = await makeFeed(prisma, { authorId: owner.id, title: "나" });
    await commentOn(a, x, 1);
    await new Promise((r) => setTimeout(r, 5));
    await commentOn(b, x, 2);
    await new Promise((r) => setTimeout(r, 5));
    await commentOn(a, y, 3); // '가' 항목이 갱신돼 위로
    const { items } = await m.listNotificationsPage(owner.id, 1);
    expect(items.map((i) => i.body)).toEqual([
      "와이님 외 1명이 '가'에 댓글을 남겼습니다.",
      "엑스님이 '나'에 댓글을 남겼습니다.",
    ]);
  });

  test("동시에 여러 댓글이 와도 한 항목(DB가 읽지 않은 같은 묶음을 하나로 제한)", async () => {
    const feed = await makeFeed(prisma, { authorId: owner.id, title: "동시" });
    const actors = [x, y, z, x, y];
    await Promise.all(actors.map((a, i) => commentOn(feed, a, i)));
    const rows = await list();
    expect(rows).toHaveLength(1);
    expect(rows[0].count).toBe(5);
    expect(rows[0].body).toMatch(/님 외 2명이 '동시'에 댓글을 남겼습니다\.$/);
  });

  test("푸시는 같은 묶음끼리 기기에서 교체되도록 tag를 붙이고, 묶인 문구로 보냄", async () => {
    const feed = await makeFeed(prisma, { authorId: owner.id, title: "푸시" });
    await commentOn(feed, x, 1);
    await commentOn(feed, y, 2);
    const payloads = sendNotification.mock.calls.map((c) =>
      JSON.parse(c[1] as string),
    );
    expect(payloads).toHaveLength(2);
    expect(payloads[0].tag).toBe(payloads[1].tag);
    expect(payloads[0].tag).toBeTruthy();
    expect(payloads[1].body).toBe(
      "와이님 외 1명이 '푸시'에 댓글을 남겼습니다.",
    );
  });
});

describe("다른 종류도 같은 기준", () => {
  test("답글: 같은 댓글에 온 답글끼리", async () => {
    const feed = await makeFeed(prisma, { title: "답글 글" });
    const parent = await prisma.comment.create({
      data: { feedId: feed.id, userId: owner.id, content: "원댓글" },
    });
    for (const [n, from] of [x, x].entries())
      await m.notifyCommentReply({
        parentId: parent.id,
        commentId: `r-${n}`,
        slug: feed.slug,
        fromUserId: from.id,
        fromNickname: from.nickname,
        content: "답",
      });
    const rows = await list();
    expect(rows).toHaveLength(1);
    expect(rows[0].body).toBe(
      "엑스님이 회원님의 댓글에 답글 2개를 남겼습니다.",
    );
  });

  test("팔로우: 새 팔로워끼리", async () => {
    for (const from of [x, y])
      await m.notifyFollow({
        followingId: owner.id,
        fromUserId: from.id,
        fromNickname: from.nickname,
      });
    const rows = await list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      body: "와이님 외 1명이 회원님을 팔로우했습니다.",
      url: `/u/${y.id}`,
    });
  });

  test("멘션: 같은 글에서 받은 멘션끼리(받는 사람마다 따로)", async () => {
    const feed = await makeFeed(prisma, { title: "멘션 글" });
    for (const [n, from] of [x, y].entries())
      await m.notifyCommentMention({
        content: "@주인 확인",
        commentId: `m-${n}`,
        slug: feed.slug,
        fromUserId: from.id,
        fromNickname: from.nickname,
      });
    const rows = await list();
    expect(rows).toHaveLength(1);
    expect(rows[0].body).toBe("와이님 외 1명이 회원님을 멘션했습니다.");
  });

  test("관리자: 가입 신청·신고끼리", async () => {
    for (const nick of ["가입1", "가입2", "가입3"])
      await m.notifyAdminSignup(nick);
    for (const t of ["comment", "feed"] as const)
      await m.notifyAdminReport({ targetType: t });
    const adminId = (
      await prisma.user.findUniqueOrThrow({
        where: { email: "admin@byjang.local" },
      })
    ).id;
    const bodies = (
      await prisma.notification.findMany({
        where: { userId: adminId },
        orderBy: { createdAt: "desc" },
      })
    ).map((r) => r.body);
    expect(bodies).toEqual([
      "새 신고 2건이 접수되었습니다.",
      "새 가입 신청: 가입3 외 2명",
    ]);
  });

  test("팔로우한 회원의 새 글·신고 처리 결과는 묶지 않음(각각 다른 일)", async () => {
    await prisma.follow.create({
      data: { followerId: owner.id, followingId: x.id },
    });
    for (const t of ["새 글 1", "새 글 2"]) {
      const f = await makeFeed(prisma, {
        authorId: x.id,
        title: t,
        status: "published",
      });
      await m.notifyFollowersNewPost(f.id);
    }
    expect(await list()).toHaveLength(2);
  });
});
