import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { setupTestDb } from "@/lib/test-db";

const { sendNotification } = vi.hoisted(() => ({ sendNotification: vi.fn() }));
vi.mock("web-push", () => ({
  setVapidDetails: vi.fn(),
  sendNotification,
}));

type Notif = typeof import("@/lib/notifications");
type Prisma = (typeof import("@/lib/prisma"))["prisma"];
let m: Notif;
let prisma: Prisma;
let cleanup: () => Promise<void>;
let authorId: string;
let replierId: string;
let parentId: string;
let feedId: string;

beforeAll(async () => {
  process.env.VAPID_PUBLIC_KEY = "pub";
  process.env.VAPID_PRIVATE_KEY = "priv";
  sendNotification.mockResolvedValue(undefined);
  const db = await setupTestDb();
  cleanup = db.cleanup;
  prisma = db.prisma as Prisma;
  m = await import("@/lib/notifications");
  const feed = await prisma.feed.create({
    data: { slug: "p", title: "T", content: "c", visibility: "public" },
  });
  feedId = feed.id;
  const a = await prisma.user.create({
    data: { email: "a@x.com", nickname: "A", passwordHash: "-" },
  });
  const b = await prisma.user.create({
    data: { email: "b@x.com", nickname: "B", passwordHash: "-" },
  });
  authorId = a.id;
  replierId = b.id;
  const c = await prisma.comment.create({
    data: { feedId: feed.id, userId: a.id, content: "원댓글" },
  });
  parentId = c.id;
});
afterAll(async () => {
  await cleanup();
});

describe("notifications", () => {
  test("create/countUnread/markAllRead", async () => {
    await m.createNotification(authorId, "알림1", "/feed/p");
    await m.createNotification(authorId, "알림2");
    expect(await m.countUnread(authorId)).toBe(2);
    await m.markAllRead(authorId);
    expect(await m.countUnread(authorId)).toBe(0);
    const { items } = await m.listNotificationsPage(authorId, 1);
    expect(items).toHaveLength(2);
  });

  test("안읽음만 보기·개별 읽음(본인 알림만, 배지 수 갱신)", async () => {
    const events = await import("@/lib/events");
    await m.markAllRead(authorId);
    const a = await m.createNotification(authorId, "개별1", "/feed/a");
    const b = await m.createNotification(authorId, "개별2", "/feed/b");
    expect(
      (
        await m.listNotificationsPage(authorId, 1, { unreadOnly: true })
      ).items.map((n) => n.body),
    ).toEqual(["개별2", "개별1"]);
    const recv: number[] = [];
    const off = events.subscribeUnread(authorId, (n) => recv.push(n));
    // 남의 알림은 읽음 처리하지 못함
    expect(await m.markNotificationRead(replierId, a.id)).toBe(false);
    expect(await m.markNotificationRead(authorId, a.id)).toBe(true);
    off();
    expect(recv).toEqual([1]);
    const unread = await m.listNotificationsPage(authorId, 1, {
      unreadOnly: true,
    });
    expect([unread.items.map((n) => n.id), unread.total]).toEqual([[b.id], 1]);
    expect(await m.countUnread(authorId)).toBe(1);
  });

  test("createNotification·markAllRead가 SSE 버스로 unread를 publish", async () => {
    const events = await import("@/lib/events");
    const recv: number[] = [];
    const off = events.subscribeUnread(replierId, (n) => recv.push(n));
    await m.createNotification(replierId, "버스알림1");
    await m.createNotification(replierId, "버스알림2");
    await m.markAllRead(replierId);
    off();
    expect(recv).toEqual([1, 2, 0]); // 누적 unread 1,2 → 읽음 0
  });

  test("notifyCommentReply: 타인 답글 → 알림 생성 + 푸시", async () => {
    sendNotification.mockClear();
    const before = await prisma.notification.count({
      where: { userId: authorId },
    });
    await m.notifyCommentReply({
      parentId,
      commentId: "reply1",
      slug: "p",
      fromUserId: replierId,
      fromNickname: "B",
      content: "답글",
    });
    const rows = await prisma.notification.findMany({
      where: { userId: authorId },
      orderBy: { createdAt: "desc" },
      take: 1,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].url).toBe("/feed/p?c=reply1"); // 답글로 딥링크
    expect(
      await prisma.notification.count({ where: { userId: authorId } }),
    ).toBe(before + 1);
  });

  test("notifyCommentReply: 본인 답글이면 생성/발송 안 함", async () => {
    sendNotification.mockClear();
    const before = await prisma.notification.count({
      where: { userId: authorId },
    });
    await m.notifyCommentReply({
      parentId,
      commentId: "reply2",
      slug: "p",
      fromUserId: authorId,
      fromNickname: "A",
      content: "셀프",
    });
    expect(
      await prisma.notification.count({ where: { userId: authorId } }),
    ).toBe(before);
    expect(sendNotification).not.toHaveBeenCalled();
  });

  test("notifyFeedComment: 최상위 댓글 → 관리자에게 알림(딥링크)", async () => {
    const { ensureAdminUser } = await import("@/lib/admin-user");
    const admin = await ensureAdminUser();
    const before = await prisma.notification.count({
      where: { userId: admin.id },
    });
    await m.notifyFeedComment({
      feedId,
      commentId: "top1",
      slug: "p",
      fromUserId: replierId,
      fromNickname: "B",
    });
    const rows = await prisma.notification.findMany({
      where: { userId: admin.id },
      orderBy: { createdAt: "desc" },
      take: 1,
    });
    expect(rows[0].url).toBe("/feed/p?c=top1");
    expect(
      await prisma.notification.count({ where: { userId: admin.id } }),
    ).toBe(before + 1);
  });

  test("notifyFeedComment: 관리자 본인 댓글이면 스킵", async () => {
    const { ensureAdminUser } = await import("@/lib/admin-user");
    const admin = await ensureAdminUser();
    const before = await prisma.notification.count({
      where: { userId: admin.id },
    });
    await m.notifyFeedComment({
      feedId,
      commentId: "top2",
      slug: "p",
      fromUserId: admin.id,
      fromNickname: "관리자",
    });
    expect(
      await prisma.notification.count({ where: { userId: admin.id } }),
    ).toBe(before);
  });

  test("notifyFeedComment: 회원 글이면 관리자 아닌 작성자에게 알림", async () => {
    // 작성자 A의 회원 글에 B가 댓글 → A에게 알림(관리자 아님).
    const memFeed = await prisma.feed.create({
      data: {
        slug: "mp",
        title: "회원글",
        content: "c",
        visibility: "members",
        status: "published",
        authorId,
      },
    });
    const before = await prisma.notification.count({
      where: { userId: authorId },
    });
    await m.notifyFeedComment({
      feedId: memFeed.id,
      commentId: "top3",
      slug: "mp",
      fromUserId: replierId,
      fromNickname: "B",
    });
    const rows = await prisma.notification.findMany({
      where: { userId: authorId },
      orderBy: { createdAt: "desc" },
      take: 1,
    });
    expect(rows[0].url).toBe("/feed/mp?c=top3");
    expect(
      await prisma.notification.count({ where: { userId: authorId } }),
    ).toBe(before + 1);
  });
});

describe("notification prefs", () => {
  test("getNotificationPrefs 기본값 true, setNotificationPrefs 갱신", async () => {
    const u = await prisma.user.create({
      data: { email: "pref@x.com", nickname: "P", passwordHash: "-" },
    });
    expect(await m.getNotificationPrefs(u.id)).toEqual({
      onReply: true,
      onComment: true,
      onMention: true,
      onFollow: true,
      onFollowedPost: true,
      onSitePost: true,
    });
    await m.setNotificationPrefs(u.id, {
      onReply: false,
      onComment: true,
      onMention: false,
      onFollow: false,
      onFollowedPost: false,
      onSitePost: false,
    });
    expect(await m.getNotificationPrefs(u.id)).toEqual({
      onReply: false,
      onComment: true,
      onMention: false,
      onFollow: false,
      onFollowedPost: false,
      onSitePost: false,
    });
  });

  test("notifyCommentMention: @닉네임 멘션된 승인 회원에게 알림(본인·off·미멘션 제외)", async () => {
    const author = await prisma.user.create({
      data: {
        email: "ma@x.com",
        nickname: "멘션작성",
        passwordHash: "-",
        status: "approved",
      },
    });
    const target = await prisma.user.create({
      data: {
        email: "mt@x.com",
        nickname: "대상회원",
        passwordHash: "-",
        status: "approved",
      },
    });
    const other = await prisma.user.create({
      data: {
        email: "mo@x.com",
        nickname: "딴사람",
        passwordHash: "-",
        status: "approved",
      },
    });
    const offUser = await prisma.user.create({
      data: {
        email: "moff@x.com",
        nickname: "멘션끔",
        passwordHash: "-",
        status: "approved",
        notifyOnMention: false,
      },
    });
    const pending = await prisma.user.create({
      data: {
        email: "mp@x.com",
        nickname: "미승인",
        passwordHash: "-",
        status: "pending",
      },
    });
    const honor = await prisma.user.create({
      data: {
        email: "mh@x.com",
        nickname: "존칭회원",
        passwordHash: "-",
        status: "approved",
      },
    });
    sendNotification.mockClear();
    // 대상회원·멘션끔·미승인·본인(멘션작성) + 존칭(@존칭회원님)을 멘션
    await m.notifyCommentMention({
      content: "@대상회원 @멘션끔 @미승인 @멘션작성 @존칭회원님 안녕",
      commentId: "mc1",
      slug: "p",
      fromUserId: author.id,
      fromNickname: "멘션작성",
    });
    const got = async (id: string) =>
      prisma.notification.count({ where: { userId: id } });
    expect(await got(target.id)).toBe(1); // 멘션된 승인 회원
    expect(await got(honor.id)).toBe(1); // @존칭회원님 — 존칭 접미도 매칭(느슨)
    expect(await got(offUser.id)).toBe(0); // 멘션 알림 off
    expect(await got(pending.id)).toBe(0); // 비승인 회원
    expect(await got(author.id)).toBe(0); // 본인 멘션 제외
    expect(await got(other.id)).toBe(0); // 멘션 안 됨
    const rows = await prisma.notification.findMany({
      where: { userId: target.id },
      take: 1,
    });
    expect(rows[0].url).toBe("/feed/p?c=mc1");
  });

  test("notifyCommentMention: 멘션 대상 구독에만 푸시를 배치 전송", async () => {
    const from = await prisma.user.create({
      data: {
        email: "pf@x.com",
        nickname: "푸시작성",
        passwordHash: "-",
        status: "approved",
      },
    });
    const u1 = await prisma.user.create({
      data: {
        email: "p1@x.com",
        nickname: "푸시하나",
        passwordHash: "-",
        status: "approved",
      },
    });
    const u2 = await prisma.user.create({
      data: {
        email: "p2@x.com",
        nickname: "푸시둘",
        passwordHash: "-",
        status: "approved",
      },
    });
    const u3 = await prisma.user.create({
      data: {
        email: "p3@x.com",
        nickname: "푸시안됨",
        passwordHash: "-",
        status: "approved",
      },
    });
    // 각 회원 구독(미멘션 u3 포함) — u3 엔드포인트로는 전송되면 안 됨.
    for (const [u, ep] of [
      [u1, "https://fcm.googleapis.com/fcm/send/ep1"],
      [u2, "https://fcm.googleapis.com/fcm/send/ep2"],
      [u3, "https://fcm.googleapis.com/fcm/send/ep3"],
    ] as const) {
      await prisma.pushSubscription.create({
        data: { userId: u.id, endpoint: ep, p256dh: "k", auth: "a" },
      });
    }
    sendNotification.mockClear();
    // 배치 증명: 대상이 여럿이어도 구독 조회는 단 한 번(in 절)이어야 N+1이 아님.
    const findManySpy = vi.spyOn(prisma.pushSubscription, "findMany");
    await m.notifyCommentMention({
      content: "@푸시하나 @푸시둘 확인",
      commentId: "mc2",
      slug: "p",
      fromUserId: from.id,
      fromNickname: "푸시작성",
    });
    expect(findManySpy).toHaveBeenCalledTimes(1); // 대상 수 무관 1쿼리
    findManySpy.mockRestore();
    const endpoints = sendNotification.mock.calls
      .map((c) => c[0].endpoint)
      .sort();
    expect(endpoints).toEqual([
      "https://fcm.googleapis.com/fcm/send/ep1",
      "https://fcm.googleapis.com/fcm/send/ep2",
    ]);
    // 멘션 대상 둘 다 인앱 1건씩(createMany 경로).
    expect(await prisma.notification.count({ where: { userId: u1.id } })).toBe(
      1,
    );
    expect(await prisma.notification.count({ where: { userId: u2.id } })).toBe(
      1,
    );
    expect(await prisma.notification.count({ where: { userId: u3.id } })).toBe(
      0,
    );
  });

  test("notifyCommentReply: 수신자가 답글 알림 off면 미생성(on이면 생성)", async () => {
    const recipient = await prisma.user.create({
      data: {
        email: "r1@x.com",
        nickname: "R1",
        passwordHash: "-",
        notifyOnReply: false,
      },
    });
    const sender = await prisma.user.create({
      data: { email: "s1@x.com", nickname: "S1", passwordHash: "-" },
    });
    const feed = await prisma.feed.create({
      data: { slug: "pf1", title: "T", content: "c", visibility: "public" },
    });
    const parent = await prisma.comment.create({
      data: { feedId: feed.id, userId: recipient.id, content: "원댓글" },
    });
    sendNotification.mockClear();
    await m.notifyCommentReply({
      parentId: parent.id,
      commentId: "rx",
      slug: "pf1",
      fromUserId: sender.id,
      fromNickname: "S1",
      content: "답글",
    });
    expect(
      await prisma.notification.count({ where: { userId: recipient.id } }),
    ).toBe(0);
    expect(sendNotification).not.toHaveBeenCalled();
    // 켜면 생성됨
    await m.setNotificationPrefs(recipient.id, {
      onReply: true,
      onComment: true,
      onMention: true,
      onFollow: true,
      onFollowedPost: true,
      onSitePost: true,
    });
    await m.notifyCommentReply({
      parentId: parent.id,
      commentId: "ry",
      slug: "pf1",
      fromUserId: sender.id,
      fromNickname: "S1",
      content: "답글2",
    });
    expect(
      await prisma.notification.count({ where: { userId: recipient.id } }),
    ).toBe(1);
  });

  test("notifyFeedComment: 글 주인이 댓글 알림 off면 미생성", async () => {
    const owner = await prisma.user.create({
      data: {
        email: "o1@x.com",
        nickname: "O1",
        passwordHash: "-",
        notifyOnComment: false,
      },
    });
    const commenter = await prisma.user.create({
      data: { email: "c1@x.com", nickname: "C1", passwordHash: "-" },
    });
    const feed = await prisma.feed.create({
      data: {
        slug: "pf2",
        title: "T",
        content: "c",
        visibility: "members",
        status: "published",
        authorId: owner.id,
      },
    });
    await m.notifyFeedComment({
      feedId: feed.id,
      commentId: "tx",
      slug: "pf2",
      fromUserId: commenter.id,
      fromNickname: "C1",
    });
    expect(
      await prisma.notification.count({ where: { userId: owner.id } }),
    ).toBe(0);
  });

  test("notifyFollow: 팔로우 알림 off면 미생성, on이면 생성", async () => {
    const target = await prisma.user.create({
      data: {
        email: "ft@x.com",
        nickname: "FT",
        passwordHash: "-",
        notifyOnFollow: false,
      },
    });
    sendNotification.mockClear();
    await m.notifyFollow({
      followingId: target.id,
      fromUserId: "someone",
      fromNickname: "팔로워A",
    });
    expect(
      await prisma.notification.count({ where: { userId: target.id } }),
    ).toBe(0);
    expect(sendNotification).not.toHaveBeenCalled();
    // 켜면 생성
    await prisma.user.update({
      where: { id: target.id },
      data: { notifyOnFollow: true },
    });
    await m.notifyFollow({
      followingId: target.id,
      fromUserId: "someone",
      fromNickname: "팔로워A",
    });
    const n = await prisma.notification.findFirst({
      where: { userId: target.id },
    });
    expect(n?.body).toContain("팔로워A");
    expect(n?.url).toBe("/u/someone");
  });
});

describe("listNotificationsPage", () => {
  test("최신순 페이지 나눔 + 전체 개수(이전 알림도 볼 수 있게)", async () => {
    const u = await prisma.user.create({
      data: { email: "paging@x.com", nickname: "페이지", passwordHash: "-" },
    });
    const base = Date.UTC(2026, 10, 1);
    await prisma.notification.createMany({
      data: Array.from({ length: 35 }, (_, i) => ({
        userId: u.id,
        body: `알림 ${i + 1}`,
        createdAt: new Date(base + i * 60_000),
      })),
    });
    const p1 = await m.listNotificationsPage(u.id, 1);
    expect(p1.total).toBe(35);
    expect(p1.pageSize).toBe(m.NOTIFICATION_PAGE_SIZE);
    expect(p1.items[0].body).toBe("알림 35");
    expect(p1.items).toHaveLength(m.NOTIFICATION_PAGE_SIZE);
    const p2 = await m.listNotificationsPage(u.id, 2);
    expect(p2.items.map((n) => n.body)).toEqual(
      Array.from(
        { length: 35 - m.NOTIFICATION_PAGE_SIZE },
        (_, i) => `알림 ${35 - m.NOTIFICATION_PAGE_SIZE - i}`,
      ),
    );
  });
});

describe("notifyContentModeration", () => {
  test("숨김·해제 안내와 이동 링크(숨긴 글은 열 수 없어 링크 없음)", async () => {
    const u = await prisma.user.create({
      data: { email: "mod@x.com", nickname: "모더", passwordHash: "-" },
    });
    await m.notifyContentModeration({
      userId: u.id,
      targetType: "comment",
      targetId: "c9",
      slug: "s",
      hidden: true,
    });
    await m.notifyContentModeration({
      userId: u.id,
      targetType: "feed",
      targetId: "f9",
      slug: "s",
      hidden: true,
    });
    await m.notifyContentModeration({
      userId: u.id,
      targetType: "feed",
      targetId: "f9",
      slug: "s",
      hidden: false,
    });
    const { items } = await m.listNotificationsPage(u.id, 1);
    expect(items.map((n) => [n.body, n.url]).reverse()).toEqual([
      ["회원님의 댓글이 신고 검토 후 가려졌습니다.", "/feed/s?c=c9"],
      ["회원님의 글이 신고 검토 후 가려졌습니다.", null],
      ["회원님의 글이 다시 공개되었습니다.", "/feed/s"],
    ]);
  });
});

describe("notifyFollowersNewPost", () => {
  test("글마다 한 번만 — 게시 취소 후 다시 게시해도 팔로워에게 또 알리지 않음", async () => {
    const author = await prisma.user.create({
      data: {
        email: "once-a@fp.test",
        nickname: "한번글쓴이",
        passwordHash: "-",
        status: "approved",
      },
    });
    const fan = await prisma.user.create({
      data: {
        email: "once-f@fp.test",
        nickname: "한번팬",
        passwordHash: "-",
        status: "approved",
      },
    });
    await prisma.follow.create({
      data: { followerId: fan.id, followingId: author.id },
    });
    const feed = await prisma.feed.create({
      data: {
        slug: "fp-once",
        title: "한 번만 알릴 글",
        content: "c",
        visibility: "members",
        status: "published",
        authorId: author.id,
      },
    });
    await m.notifyFollowersNewPost(feed.id);
    await m.notifyFollowersNewPost(feed.id); // 게시 취소 → 다시 게시
    expect(await prisma.notification.count({ where: { userId: fan.id } })).toBe(
      1,
    );
    expect(
      (await prisma.feed.findUniqueOrThrow({ where: { id: feed.id } }))
        .announcedAt,
    ).not.toBeNull();
  });

  test("작성자를 팔로우하는 승인 회원 중 설정 켠 사람에게 인앱+푸시(글로 딥링크), 차단·설정 끔·비팔로워 제외", async () => {
    const mk = (n: string, extra: object = {}) =>
      prisma.user.create({
        data: {
          email: `${n}@fp.test`,
          nickname: n,
          passwordHash: "-",
          status: "approved",
          ...extra,
        },
      });
    const author = await mk("글쓴이");
    const fan = await mk("팬");
    const muted = await mk("끈팬", { notifyOnFollowedPost: false });
    const blocked = await mk("차단팬", { status: "blocked" });
    const stranger = await mk("남");
    for (const f of [fan, muted, blocked])
      await prisma.follow.create({
        data: { followerId: f.id, followingId: author.id },
      });
    const feed = await prisma.feed.create({
      data: {
        slug: "fp-new",
        title:
          "아주 긴 제목이 들어간 새 글입니다 — 알림 문구에서는 적당히 잘라서 보여 줘야 합니다",
        content: "c",
        visibility: "members",
        status: "published",
        authorId: author.id,
      },
    });
    sendNotification.mockClear();
    await prisma.pushSubscription.create({
      data: {
        userId: fan.id,
        endpoint: "https://fcm.googleapis.com/fcm/send/fp",
        p256dh: "k",
        auth: "a",
      },
    });

    await m.notifyFollowersNewPost(feed.id);

    const got = await prisma.notification.findMany({
      where: {
        userId: { in: [fan.id, muted.id, blocked.id, stranger.id, author.id] },
      },
    });
    expect(got.map((n) => n.userId)).toEqual([fan.id]);
    expect(got[0].url).toBe("/feed/fp-new");
    expect(got[0].body).toMatch(/^글쓴이님이 새 글을 올렸습니다: '/);
    expect(got[0].body).toContain("…'"); // 긴 제목은 잘림
    expect(got[0].body.length).toBeLessThan(80);
    expect(sendNotification).toHaveBeenCalledTimes(1);
  });

  test("게시되지 않았거나 숨김·관리자 글이면 보내지 않음", async () => {
    const author = await prisma.user.create({
      data: {
        email: "a2@fp.test",
        nickname: "작성2",
        passwordHash: "-",
        status: "approved",
      },
    });
    const fan = await prisma.user.create({
      data: {
        email: "f2@fp.test",
        nickname: "팬2",
        passwordHash: "-",
        status: "approved",
      },
    });
    await prisma.follow.create({
      data: { followerId: fan.id, followingId: author.id },
    });
    const base = { content: "c", visibility: "members", authorId: author.id };
    const draft = await prisma.feed.create({
      data: { ...base, slug: "fp-d", title: "초안", status: "draft" },
    });
    const hidden = await prisma.feed.create({
      data: {
        ...base,
        slug: "fp-h",
        title: "숨김",
        status: "published",
        hiddenAt: new Date(),
      },
    });
    const admin = await prisma.feed.create({
      data: {
        slug: "fp-a",
        title: "관리자 글",
        content: "c",
        visibility: "public",
        status: "published",
      },
    });
    for (const f of [draft, hidden, admin])
      await m.notifyFollowersNewPost(f.id);
    await m.notifyFollowersNewPost("없는-id");
    expect(await prisma.notification.count({ where: { userId: fan.id } })).toBe(
      0,
    );
  });
});

describe("숨긴 회원이 일으킨 알림은 오지 않음", () => {
  const mk = (n: string) =>
    prisma.user.create({
      data: {
        email: `${n}@mute.test`,
        nickname: n,
        passwordHash: "-",
        status: "approved",
      },
    });
  const count = (userId: string) =>
    prisma.notification.count({ where: { userId } });

  test("팔로우·답글·내 글 댓글·멘션·팔로우한 회원 새 글", async () => {
    const me = await mk("뮤트수신자");
    const noisy = await mk("시끄러운회원");
    await prisma.mute.create({ data: { muterId: me.id, mutedId: noisy.id } });
    const myFeed = await prisma.feed.create({
      data: {
        slug: "mute-my-feed",
        title: "내 글",
        content: "c",
        visibility: "members",
        authorId: me.id,
        status: "published",
      },
    });
    const myComment = await prisma.comment.create({
      data: { feedId: myFeed.id, userId: me.id, content: "내 댓글" },
    });
    const before = await count(me.id);

    await m.notifyFollow({
      followingId: me.id,
      fromUserId: noisy.id,
      fromNickname: "시끄러운회원",
    });
    await m.notifyCommentReply({
      parentId: myComment.id,
      commentId: "r1",
      slug: myFeed.slug,
      fromUserId: noisy.id,
      fromNickname: "시끄러운회원",
      content: "답글",
    });
    await m.notifyFeedComment({
      feedId: myFeed.id,
      commentId: "c2",
      slug: myFeed.slug,
      fromUserId: noisy.id,
      fromNickname: "시끄러운회원",
    });
    await m.notifyCommentMention({
      content: "@뮤트수신자 안녕",
      commentId: "c3",
      slug: myFeed.slug,
      fromUserId: noisy.id,
      fromNickname: "시끄러운회원",
    });
    await prisma.follow.create({
      data: { followerId: me.id, followingId: noisy.id },
    });
    const noisyPost = await prisma.feed.create({
      data: {
        slug: "mute-noisy-post",
        title: "새 글",
        content: "c",
        visibility: "members",
        authorId: noisy.id,
        status: "published",
      },
    });
    await m.notifyFollowersNewPost(noisyPost.id);

    expect(await count(me.id)).toBe(before);
  });

  test("숨기지 않은 회원의 알림은 그대로", async () => {
    const me = await mk("뮤트안함수신자");
    const other = await mk("보통회원");
    await m.notifyFollow({
      followingId: me.id,
      fromUserId: other.id,
      fromNickname: "보통회원",
    });
    expect(await count(me.id)).toBe(1);
  });
});

describe("멘션 매칭(각 @ 위치에서 가장 긴 닉네임)", () => {
  const mk = (n: string) =>
    prisma.user.create({
      data: {
        email: `${encodeURIComponent(n)}@mention.test`,
        nickname: n,
        passwordHash: "-",
        status: "approved",
      },
    });
  const notified = async (ids: string[]) =>
    (
      await prisma.notification.findMany({
        where: { userId: { in: ids }, body: { contains: "멘션" } },
      })
    ).map((n) => n.userId);

  test("'@Kimchi'는 Kimchi만(접두 닉네임 Kim 오탐 없음), '@철수님'처럼 조사가 붙어도 철수", async () => {
    const kim = await mk("Kim");
    const kimchi = await mk("Kimchi");
    const cs = await mk("철수");
    const from = await mk("보낸이M");
    await m.notifyCommentMention({
      content: "@Kimchi 그리고 @철수님 안녕",
      commentId: "cm1",
      slug: "p",
      fromUserId: from.id,
      fromNickname: "보낸이M",
    });
    expect((await notified([kim.id, kimchi.id, cs.id])).sort()).toEqual(
      [kimchi.id, cs.id].sort(),
    );
  });

  test("댓글 하나로 알릴 수 있는 인원 상한(MAX_MENTIONS)", async () => {
    const from = await mk("보낸이N");
    const many = [];
    for (let i = 0; i < m.MAX_MENTIONS + 3; i++)
      many.push(await mk(`다수${i}호`));
    await m.notifyCommentMention({
      content: many.map((u) => `@${u.nickname}`).join(" "),
      commentId: "cm2",
      slug: "p",
      fromUserId: from.id,
      fromNickname: "보낸이N",
    });
    expect(await notified(many.map((u) => u.id))).toHaveLength(m.MAX_MENTIONS);
  });
});

describe("notifyReportersResult(신고 처리 결과를 신고자에게)", () => {
  test("가림·기각 안내를 승인 회원 신고자에게만(차단·탈퇴 회원 제외), 링크 없음", async () => {
    const ok1 = await prisma.user.create({
      data: {
        email: "rr1@x.com",
        nickname: "신고1",
        passwordHash: "-",
        status: "approved",
      },
    });
    const ok2 = await prisma.user.create({
      data: {
        email: "rr2@x.com",
        nickname: "신고2",
        passwordHash: "-",
        status: "approved",
      },
    });
    const blocked = await prisma.user.create({
      data: {
        email: "rr3@x.com",
        nickname: "신고3",
        passwordHash: "-",
        status: "blocked",
      },
    });
    await m.notifyReportersResult({
      reporterIds: [ok1.id, blocked.id],
      targetType: "comment",
      hidden: true,
    });
    await m.notifyReportersResult({
      reporterIds: [ok2.id],
      targetType: "feed",
      hidden: false,
    });
    const one = (await m.listNotificationsPage(ok1.id, 1)).items;
    expect(one.map((n) => [n.body, n.url])).toEqual([
      ["신고하신 댓글이 검토 후 가려졌습니다. 신고해 주셔서 감사합니다.", null],
    ]);
    const two = (await m.listNotificationsPage(ok2.id, 1)).items;
    expect(two.map((n) => n.body)).toEqual([
      "신고하신 글을 검토했지만 운영 원칙 위반으로 보기 어려워 그대로 둡니다.",
    ]);
    expect((await m.listNotificationsPage(blocked.id, 1)).items).toEqual([]);
    await expect(
      m.notifyReportersResult({
        reporterIds: [],
        targetType: "feed",
        hidden: true,
      }),
    ).resolves.toBeUndefined();
  });
});

describe("프로필 신고 결과", () => {
  test("신고자 문구(프로필) + 초기화된 회원에게 안내(내 정보로)", async () => {
    const rep = await prisma.user.create({
      data: {
        email: "pr1@x.com",
        nickname: "프신고",
        passwordHash: "-",
        status: "approved",
      },
    });
    const owner = await prisma.user.create({
      data: {
        email: "pr2@x.com",
        nickname: "프주인",
        passwordHash: "-",
        status: "approved",
      },
    });
    await m.notifyReportersResult({
      reporterIds: [rep.id],
      targetType: "user",
      hidden: true,
    });
    await m.notifyProfileReset(owner.id);
    expect(
      (await m.listNotificationsPage(rep.id, 1)).items.map((n) => n.body),
    ).toEqual([
      "신고하신 프로필이 검토 후 초기화되었습니다. 신고해 주셔서 감사합니다.",
    ]);
    expect(
      (await m.listNotificationsPage(owner.id, 1)).items.map((n) => [
        n.body,
        n.url,
      ]),
    ).toEqual([
      [
        "회원님의 프로필(닉네임·소개·사진)이 신고 검토 후 초기화되었습니다. 내 정보에서 다시 설정할 수 있습니다.",
        "/account",
      ],
    ]);
  });
});

describe("알림 일괄 생성 — 안 읽은 수는 열린 탭이 있는 회원만", () => {
  test("실시간 연결이 없는 회원의 안 읽은 알림 수는 세지 않는다(회원 전원을 매번 세던 것)", async () => {
    const { subscribeUnread } = await import("@/lib/events");
    const vi = (await import("vitest")).vi;
    const on = await prisma.user.create({
      data: {
        email: "live@x.com",
        nickname: "열린탭",
        passwordHash: "-",
        status: "approved",
      },
    });
    const off = await prisma.user.create({
      data: {
        email: "off@x.com",
        nickname: "닫힌탭",
        passwordHash: "-",
        status: "approved",
      },
    });
    const got: number[] = [];
    const unsub = subscribeUnread(on.id, (n) => got.push(n));
    const spy = vi.spyOn(prisma.notification, "groupBy");
    await m.notifyReportersResult({
      reporterIds: [on.id, off.id],
      targetType: "comment",
      hidden: true,
    });
    const where = (
      spy.mock.calls[0]?.[0] as { where: { userId: { in: string[] } } }
    ).where;
    expect(where.userId.in).toEqual([on.id]);
    expect(got).toEqual([1]);
    spy.mockClear();
    unsub();
    await m.notifyReportersResult({
      reporterIds: [off.id],
      targetType: "comment",
      hidden: true,
    });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    expect(await prisma.notification.count({ where: { userId: off.id } })).toBe(
      2,
    ); // 알림 자체는 생성
  });
});

describe("알림 목록 정렬 — 같은 시각이면 나중에 생긴 것부터", () => {
  test("같은 밀리초에 생긴 알림도 순서가 정해진다(인덱스 순서 = 생성 순서의 역순) — id(무작위)로 정렬하면 오히려 뒤섞인다", async () => {
    const u = await prisma.user.create({
      data: {
        email: "tie@x.com",
        nickname: "동시",
        passwordHash: "-",
        status: "approved",
      },
    });
    const at = new Date();
    await prisma.notification.createMany({
      data: Array.from({ length: 5 }, (_, i) => ({
        id: `tie-${i}`,
        userId: u.id,
        body: `알림 ${i}`,
        createdAt: at,
      })),
    });
    const { items } = await m.listNotificationsPage(u.id, 1);
    expect(items.map((n) => n.id)).toEqual([
      "tie-4",
      "tie-3",
      "tie-2",
      "tie-1",
      "tie-0",
    ]);
  });
});
