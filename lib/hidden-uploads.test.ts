// 신고로 가린 회원 글의 이미지 — nginx가 /uploads/를 디스크에서 바로 내주므로, 가리면 파일을 공개 폴더 밖으로 옮겨야
// 주소만 아는 사람에게서 막힌다. 되살리면 제자리로.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { setupTestDb } from "@/lib/test-db";
import { makeFeed, makeUser } from "@/lib/test-factories";

type Db = Awaited<ReturnType<typeof setupTestDb>>["prisma"];
let prisma: Db;
let cleanup: () => Promise<void>;
let root: string;
let pub: string;
let hid: string;
let h: typeof import("@/lib/hidden-uploads");
let reports: typeof import("@/lib/reports");

let seq = 0;
const name = () =>
  `00000000-0000-4000-9000-${String(++seq).padStart(12, "0")}.png`;
const inPublic = (n: string) => existsSync(join(pub, n));
const inHidden = (n: string) => existsSync(join(hid, n));

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "hidden-uploads-"));
  pub = join(root, "uploads");
  hid = join(root, "uploads-hidden");
  mkdirSync(pub);
  process.env.UPLOAD_DIR = pub; // save-image가 모듈 로드 시 읽음 → import 전에
  const db = await setupTestDb();
  prisma = db.prisma;
  cleanup = db.cleanup;
  h = await import("@/lib/hidden-uploads");
  reports = await import("@/lib/reports");
});
afterAll(async () => {
  await cleanup();
  rmSync(root, { recursive: true, force: true });
});

// 작성자 소유 글 이미지 업로드(파일 + 기록)
async function upload(ownerId: string | null, kind = "post") {
  const n = name();
  writeFileSync(join(pub, n), "img");
  await prisma.upload.create({ data: { name: n, ownerId, kind } });
  return n;
}

describe("가린 회원 글의 이미지", () => {
  test("가리면 작성자가 글 이미지로 올린 파일만 공개 폴더 밖으로, 되살리면 제자리로", async () => {
    const author = await makeUser(prisma);
    const other = await makeUser(prisma);
    const mine = await upload(author.id);
    const mine2 = await upload(author.id);
    const avatar = await upload(author.id, "avatar"); // 아바타는 글 이미지가 아님 — 건드리지 않음
    const admins = await upload(null, "admin");
    const f = await makeFeed(prisma, {
      authorId: author.id,
      status: "published",
      content: `![a](/uploads/${mine}?w=10&h=10)\n\n[r]: /uploads/${mine2}\n\n![b][r]\n\n![c](/uploads/${avatar})\n\n![d](/uploads/${admins})`,
    });
    await makeFeed(prisma, { authorId: other.id, status: "published" });

    await reports.hideTarget("feed", f.id);
    expect([inPublic(mine), inHidden(mine)]).toEqual([false, true]);
    expect([inPublic(mine2), inHidden(mine2)]).toEqual([false, true]);
    expect(inPublic(avatar)).toBe(true);
    expect(inPublic(admins)).toBe(true);

    await reports.unhideTarget("feed", f.id);
    expect([inPublic(mine), inHidden(mine)]).toEqual([true, false]);
    expect([inPublic(mine2), inHidden(mine2)]).toEqual([true, false]);
  });

  test("같은 작성자의 다른 공개 글에도 쓰인 이미지는 그대로(그 글이 깨지지 않게)", async () => {
    const author = await makeUser(prisma);
    const shared = await upload(author.id);
    const only = await upload(author.id);
    const f = await makeFeed(prisma, {
      authorId: author.id,
      status: "published",
      content: `![](/uploads/${shared})\n\n![](/uploads/${only})`,
    });
    await makeFeed(prisma, {
      authorId: author.id,
      status: "published",
      content: `다른 글 ![](/uploads/${shared})`,
    });
    await reports.hideTarget("feed", f.id);
    expect(inPublic(shared)).toBe(true);
    expect(inHidden(only)).toBe(true);
  });

  test("댓글을 가리는 건 글 이미지와 무관, 파일이 이미 없어도 실패하지 않음", async () => {
    const author = await makeUser(prisma);
    const gone = name(); // 기록만 있고 파일 없음
    await prisma.upload.create({
      data: { name: gone, ownerId: author.id, kind: "post" },
    });
    const f = await makeFeed(prisma, {
      authorId: author.id,
      status: "published",
      content: `![](/uploads/${gone})`,
    });
    await expect(reports.hideTarget("feed", f.id)).resolves.not.toBeNull();
    await expect(reports.unhideTarget("feed", f.id)).resolves.not.toBeNull();
  });

  test("정리 작업: 이미 가려진 글(배포 전에 가렸거나 옮기기가 실패한 글)의 이미지도 옮긴다", async () => {
    const author = await makeUser(prisma);
    const n1 = await upload(author.id);
    await makeFeed(prisma, {
      authorId: author.id,
      status: "published",
      hiddenAt: new Date(),
      content: `![](/uploads/${n1})`,
    });
    const moved = await h.sweepHiddenFeedImages();
    expect(moved).toBeGreaterThanOrEqual(1);
    expect(inHidden(n1)).toBe(true);
    await expect(h.sweepHiddenFeedImages()).resolves.toBe(0); // 다시 돌려도 할 일 없음
  });

  test("가린 글이 지워지면, 옮겨 둔 파일도 유예 기간 뒤 고아 정리로 삭제", async () => {
    const author = await makeUser(prisma);
    const n1 = await upload(author.id);
    const f = await makeFeed(prisma, {
      authorId: author.id,
      status: "published",
      content: `![](/uploads/${n1})`,
    });
    await reports.hideTarget("feed", f.id);
    const { pruneOrphanUploads } = await import("@/lib/upload-cleanup");
    const old = new Date(Date.now() - 60 * 86_400_000);
    utimesSync(join(hid, n1), old, old);
    await pruneOrphanUploads(new Date(), hid);
    expect(inHidden(n1)).toBe(true); // 가린 글이 아직 있으면 남김
    await prisma.feed.delete({ where: { id: f.id } });
    await pruneOrphanUploads(new Date(), hid);
    expect(inHidden(n1)).toBe(false);
  });
});

describe("가린 글 이미지 — 우회 막기", () => {
  test("같은 이미지를 넣은 임시저장 글·댓글 속 주소 글자는 '다른 곳에서 쓰는 중'이 아니다 — 그래도 옮긴다", async () => {
    const author = await makeUser(prisma);
    const n1 = await upload(author.id);
    const f = await makeFeed(prisma, {
      authorId: author.id,
      status: "published",
      content: `![](/uploads/${n1})`,
    });
    await makeFeed(prisma, {
      authorId: author.id,
      status: "draft",
      content: `![](/uploads/${n1})`,
    });
    const other = await makeFeed(prisma, {
      status: "published",
      content: "다른 글",
    });
    await prisma.comment.create({
      data: { feedId: other.id, userId: author.id, content: `/uploads/${n1}` },
    });
    await reports.hideTarget("feed", f.id);
    expect(inPublic(n1)).toBe(false);
    expect(inHidden(n1)).toBe(true);
  });

  test("이미지가 아니라 링크로 넣은 업로드 파일도 옮기고, 되살리면 돌려놓는다", async () => {
    const author = await makeUser(prisma);
    const n1 = await upload(author.id);
    const f = await makeFeed(prisma, {
      authorId: author.id,
      status: "published",
      content: `[원본 보기](/uploads/${n1})`,
    });
    await reports.hideTarget("feed", f.id);
    expect(inHidden(n1)).toBe(true);
    await reports.unhideTarget("feed", f.id);
    expect(inPublic(n1)).toBe(true);
  });

  test("정리 작업은 이미 옮긴 파일에 대해 다시 본문을 훑지 않는다", async () => {
    const vi = (await import("vitest")).vi;
    const author = await makeUser(prisma);
    const n1 = await upload(author.id);
    await makeFeed(prisma, {
      authorId: author.id,
      status: "published",
      hiddenAt: new Date(),
      content: `![](/uploads/${n1})`,
    });
    // 같은 파일의 앞 테스트들이 남긴 가린 글(다른 공개 글과 공유한 이미지 등)은 매번 검사 대상 — 차이만 본다.
    const raw = vi.spyOn(prisma, "$queryRaw");
    await h.sweepHiddenFeedImages(); // n1을 옮김(검사 1회 포함)
    const first = raw.mock.calls.length;
    raw.mockClear();
    await h.sweepHiddenFeedImages(); // n1은 이미 옮겨져 검사하지 않음
    expect(raw.mock.calls.length).toBe(first - 1);
    expect(inHidden(n1)).toBe(true);
    raw.mockRestore();
  });
});
