// 글 주소(slug)가 바뀌어도 옛 주소로 들어오면 새 주소로 — 공유 링크·검색 결과·RSS 리더 링크가 끊기지 않게.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeFeed } from "@/lib/test-factories";

type Db = (typeof import("@/lib/prisma"))["prisma"];
let m: typeof import("@/lib/feed-slugs");
let prisma: Db;
let cleanup: () => Promise<void>;

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma as Db;
  cleanup = db.cleanup;
  m = await import("@/lib/feed-slugs");
});
afterAll(async () => {
  await cleanup();
});

const rename = (id: string, from: string, to: string) =>
  prisma.$transaction(async (tx) => {
    await tx.feed.update({ where: { id }, data: { slug: to } });
    await m.recordSlugChange(tx, id, from, to);
  });

describe("옛 글 주소", () => {
  test("바꾼 뒤 옛 주소는 지금 주소로, 여러 번 바꿔도 모두 마지막 주소로", async () => {
    const f = await makeFeed(prisma, { slug: "a" });
    await rename(f.id, "a", "b");
    expect(await m.resolveSlugAlias("a")).toBe("b");
    await rename(f.id, "b", "c");
    expect(await m.resolveSlugAlias("a")).toBe("c");
    expect(await m.resolveSlugAlias("b")).toBe("c");
  });

  test("예전 주소로 되돌리면 그 주소는 다시 진짜 주소(옛 주소 기록 삭제)", async () => {
    const f = await makeFeed(prisma, { slug: "x1" });
    await rename(f.id, "x1", "x2");
    await rename(f.id, "x2", "x1");
    expect(await m.resolveSlugAlias("x1")).toBeNull();
    expect(await m.resolveSlugAlias("x2")).toBe("x1");
  });

  test("주소가 같으면 아무것도 안 함, 모르는 주소는 null, 글을 지우면 옛 주소도 사라짐", async () => {
    const f = await makeFeed(prisma, { slug: "same" });
    await rename(f.id, "same", "same");
    expect(await prisma.feedSlugAlias.count({ where: { feedId: f.id } })).toBe(
      0,
    );
    expect(await m.resolveSlugAlias("never")).toBeNull();
    await rename(f.id, "same", "same2");
    await prisma.feed.delete({ where: { id: f.id } });
    expect(await m.resolveSlugAlias("same")).toBeNull();
  });

  test("다른 글이 옛 주소를 새로 쓰면(새 글 slug) 그 글이 우선 — 옛 주소 기록을 지움", async () => {
    const old = await makeFeed(prisma, { slug: "taken" });
    await rename(old.id, "taken", "moved");
    await prisma.$transaction((tx) => m.claimSlug(tx, "taken"));
    expect(await m.resolveSlugAlias("taken")).toBeNull();
  });
});
