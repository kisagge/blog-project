// @vitest-environment node
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeFeed, makeUser } from "@/lib/test-factories";

type Db = (typeof import("@/lib/prisma"))["prisma"];
let GET: typeof import("@/app/feed/tags/[slug]/rss.xml/route").GET;
let prisma: Db;
let cleanup: () => Promise<void>;

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma as Db;
  cleanup = db.cleanup;
  ({ GET } = await import("@/app/feed/tags/[slug]/rss.xml/route"));
  const tag = await prisma.tag.create({
    data: { name: "리액트", slug: "리액트" },
  });
  const member = await makeUser(prisma);
  const add = async (title: string, over: object) => {
    const f = await makeFeed(prisma, { title, status: "published", ...over });
    await prisma.feedTag.create({ data: { feedId: f.id, tagId: tag.id } });
  };
  await add("공개 글", { visibility: "public" });
  await add("회원 글", { visibility: "members", authorId: member.id });
  await add("비공개 글", { visibility: "private" });
  await prisma.tag.create({ data: { name: "비밀", slug: "비밀" } });
});
afterAll(async () => {
  await cleanup();
});

const get = (slug: string) =>
  GET(new Request(`http://x/feed/tags/${encodeURIComponent(slug)}/rss.xml`), {
    params: Promise.resolve({ slug: encodeURIComponent(slug) }),
  });

describe("태그별 RSS", () => {
  test("공개 글만(피드 리더는 비로그인), 채널 제목에 태그", async () => {
    const res = await get("리액트");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("xml");
    const xml = await res.text();
    expect(xml).toContain("#리액트");
    expect(xml).toContain("공개 글");
    expect(xml).not.toContain("회원 글");
    expect(xml).not.toContain("비공개 글");
  });

  test("없는 태그·공개 글이 없는 태그는 404(태그 페이지와 같은 기준)", async () => {
    expect((await get("없음")).status).toBe(404);
    expect((await get("비밀")).status).toBe(404);
  });
});
