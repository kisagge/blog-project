// 목록·탐색: 팔로워·팔로잉 목록, 인기·태그·관련 글의 숨긴 회원 제외.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeFeed, makeUser } from "@/lib/test-factories";

type Db = (typeof import("@/lib/prisma"))["prisma"];
let follows: typeof import("@/lib/follows");
let feeds: typeof import("@/lib/feeds");
let prisma: Db;
let cleanup: () => Promise<void>;

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma as Db;
  cleanup = db.cleanup;
  follows = await import("@/lib/follows");
  feeds = await import("@/lib/feeds");
});
afterAll(async () => {
  await cleanup();
});

describe("팔로워·팔로잉 목록", () => {
  test("최근 팔로우 순, 승인 회원만(차단·탈퇴 제외), 페이지 나눔과 전체 수", async () => {
    const star = await makeUser(prisma, { nickname: "스타" });
    const fans = [];
    for (let i = 0; i < 3; i++)
      fans.push(await makeUser(prisma, { nickname: `팬${i}` }));
    const blocked = await makeUser(prisma, {
      nickname: "차단됨",
      status: "blocked",
    });
    for (const [i, f] of [...fans, blocked].entries())
      await prisma.follow.create({
        data: {
          followerId: f.id,
          followingId: star.id,
          createdAt: new Date(2026, 0, i + 1),
        },
      });
    const p1 = await follows.listFollowers(star.id, 1, 2);
    expect(p1.total).toBe(3);
    expect(p1.items.map((u) => u.nickname)).toEqual(["팬2", "팬1"]);
    expect(p1.items[0]).toMatchObject({ id: fans[2].id, avatarUrl: null });
    expect(
      (await follows.listFollowers(star.id, 2, 2)).items.map((u) => u.nickname),
    ).toEqual(["팬0"]);
    const following = await follows.listFollowing(fans[0].id, 1);
    expect(following.items.map((u) => u.nickname)).toEqual(["스타"]);
  });
});

describe("숨긴 회원의 글 제외(인기·태그·관련)", () => {
  test("숨긴 회원의 글만 빠지고 관리자 글·다른 회원 글은 그대로", async () => {
    const muted = await makeUser(prisma, { nickname: "숨긴작성자" });
    const other = await makeUser(prisma, { nickname: "다른작성자" });
    const tag = await prisma.tag.create({
      data: { name: "공통태그", slug: "공통태그" },
    });
    const mk = async (
      title: string,
      authorId: string | null,
      viewCount: number,
    ) => {
      const f = await makeFeed(prisma, {
        title,
        authorId,
        status: "published",
        visibility: "members",
        viewCount,
      });
      await prisma.feedTag.create({ data: { feedId: f.id, tagId: tag.id } });
      return f;
    };
    const base = await mk("기준 글", null, 1);
    await mk("숨긴 회원 글", muted.id, 100);
    await mk("다른 회원 글", other.id, 50);
    await mk("관리자 글", null, 10);
    const ex = [muted.id];
    const titles = (rows: { title: string }[]) => rows.map((r) => r.title);

    expect(titles(await feeds.getVisibleTopFeeds("member"))).toContain(
      "숨긴 회원 글",
    );
    expect(
      titles(await feeds.getVisibleTopFeeds("member", 20, ex)),
    ).not.toContain("숨긴 회원 글");
    expect(titles(await feeds.getVisibleTopFeeds("member", 20, ex))).toEqual(
      expect.arrayContaining(["다른 회원 글", "관리자 글"]),
    );
    expect(
      titles(await feeds.getFeedsByTag("공통태그", "member", ex)),
    ).not.toContain("숨긴 회원 글");
    expect(
      titles(await feeds.getFeedsByTag("공통태그", "member", ex)),
    ).toContain("관리자 글");
    const related = await feeds.getRelatedFeeds(
      base.id,
      ["공통태그"],
      "member",
      5,
      ex,
    );
    expect(titles(related)).not.toContain("숨긴 회원 글");
    expect(titles(related)).toContain("다른 회원 글");
  });
});
