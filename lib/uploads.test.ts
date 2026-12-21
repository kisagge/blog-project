// @vitest-environment node
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { setupTestDb } from "@/lib/test-db";
import { makeUser } from "@/lib/test-factories";
import { pngFile } from "@/test/helpers";
import { hasSecret, jpegWithMetadata } from "@/test/image-fixtures";

type Mod = typeof import("@/lib/uploads");
let m: Mod;
let prisma: Awaited<ReturnType<typeof setupTestDb>>["prisma"];
let cleanup: () => Promise<void>;
let dir: string;
let alice: string, bob: string;

const fileOf = (url: string) =>
  join(dir, url.slice("/uploads/".length).split("?")[0]);
const urlOf = (r: { url: string } | { error: string }) => {
  if (!("url" in r)) throw new Error(r.error);
  return r.url;
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "uploads-"));
  process.env.UPLOAD_DIR = dir; // save-image가 모듈 로드 시 읽음 → import 전에 설정
  const db = await setupTestDb();
  prisma = db.prisma;
  cleanup = db.cleanup;
  alice = (await makeUser(prisma)).id;
  bob = (await makeUser(prisma)).id;
  m = await import("@/lib/uploads");
});
afterAll(async () => {
  await cleanup();
  rmSync(dir, { recursive: true, force: true });
});

describe("uploads (소유 기록)", () => {
  test("saveOwnedImage: 파일 저장 + 소유자·종류 기록", async () => {
    const url = urlOf(await m.saveOwnedImage(pngFile(), alice, "avatar"));
    expect(existsSync(fileOf(url))).toBe(true);
    const name = url.slice("/uploads/".length).split("?")[0];
    expect(await prisma.upload.findUnique({ where: { name } })).toMatchObject({
      ownerId: alice,
      kind: "avatar",
    });
  });

  test("형식 오류는 기록 없이 에러", async () => {
    const before = await prisma.upload.count();
    const r = await m.saveOwnedImage(
      new File([Buffer.from("not image")], "a.png", { type: "image/png" }),
      alice,
      "avatar",
    );
    expect(r).toHaveProperty("error");
    expect(await prisma.upload.count()).toBe(before);
  });

  test("isOwnedUpload: 소유자·종류가 모두 맞을 때만 true", async () => {
    const url = urlOf(await m.saveOwnedImage(pngFile(), alice, "avatar"));
    expect(await m.isOwnedUpload(url, alice, "avatar")).toBe(true);
    expect(await m.isOwnedUpload(url, bob, "avatar")).toBe(false);
    expect(await m.isOwnedUpload(url, alice, "post")).toBe(false);
    expect(await m.isOwnedUpload("/uploads/nope.png", alice, "avatar")).toBe(
      false,
    );
    expect(await m.isOwnedUpload("https://x.com/a.png", alice, "avatar")).toBe(
      false,
    );
  });

  test("deleteOwnedUpload: 남의 파일은 지우지 않고, 본인 파일만 기록·파일 삭제", async () => {
    const url = urlOf(await m.saveOwnedImage(pngFile(), alice, "avatar"));
    expect(await m.deleteOwnedUpload(url, bob, "avatar")).toBe(false);
    expect(existsSync(fileOf(url))).toBe(true);
    expect(await m.deleteOwnedUpload(url, alice, "avatar")).toBe(true);
    expect(existsSync(fileOf(url))).toBe(false);
  });

  test("글 본문이 아직 쓰는 파일은 지우지 않음(예전에 아바타 파일을 글에 넣어 둔 경우 — 아바타를 바꿔도 글 그림 유지)", async () => {
    const url = urlOf(await m.saveOwnedImage(pngFile(), alice, "avatar"));
    await prisma.feed.create({
      data: {
        slug: "uses-avatar-file",
        title: "아바타 파일을 쓰는 글",
        content: `![](${url})`,
        status: "published",
        visibility: "members",
        authorId: alice,
      },
    });
    expect(await m.deleteOwnedUpload(url, alice, "avatar")).toBe(false);
    expect(existsSync(fileOf(url))).toBe(true);
  });

  test("관리자 업로드(ownerId null)는 회원이 지울 수 없음", async () => {
    const url = urlOf(await m.saveOwnedImage(pngFile(), null, "admin"));
    expect(await m.deleteOwnedUpload(url, alice, "avatar")).toBe(false);
    expect(await m.isOwnedUpload(url, null, "admin")).toBe(true);
    expect(existsSync(fileOf(url))).toBe(true);
  });

  test("canUseAsAvatar: 본인 아바타 업로드·현재 아바타(기록 없는 옛 파일)만 허용", async () => {
    const mine = urlOf(await m.saveOwnedImage(pngFile(), alice, "avatar"));
    const others = urlOf(await m.saveOwnedImage(pngFile(), bob, "avatar"));
    const myPostImage = urlOf(await m.saveOwnedImage(pngFile(), alice, "post"));
    const admin = urlOf(await m.saveOwnedImage(pngFile(), null, "admin"));
    expect(await m.canUseAsAvatar(alice, mine)).toBe(true);
    expect(await m.canUseAsAvatar(alice, others)).toBe(false);
    expect(await m.canUseAsAvatar(alice, myPostImage)).toBe(false);
    expect(await m.canUseAsAvatar(alice, admin)).toBe(false);
    // 소유 기록 도입 전 지정해 둔 현재 아바타는 그대로 유지 가능(쿼리 차이 무시)
    const legacy = "/uploads/11111111-1111-1111-1111-111111111111.png";
    await prisma.user.update({
      where: { id: alice },
      data: { avatarUrl: `${legacy}?w=1&h=1` },
    });
    expect(await m.canUseAsAvatar(alice, legacy)).toBe(true);
    expect(await m.canUseAsAvatar(bob, legacy)).toBe(false);
  });
});

describe("업로드 보호 — 사진 속 정보 제거·회원별 용량 상한", () => {
  const HOUR = 3600_000;
  const fake = (ownerId: string | null, size: number, hoursAgo = 0) =>
    prisma.upload.create({
      data: {
        name: `${crypto.randomUUID()}.png`,
        ownerId,
        kind: ownerId ? "post" : "admin",
        size,
        createdAt: new Date(Date.now() - hoursAgo * HOUR),
      },
    });

  test("저장된 파일엔 위치·기기 정보가 없고(방향만 유지), 기록에 저장 크기를 남김", async () => {
    const jpg = new File([new Uint8Array(jpegWithMetadata())], "photo.jpg", {
      type: "image/jpeg",
    });
    const url = urlOf(await m.saveOwnedImage(jpg, alice, "post"));
    const saved = readFileSync(fileOf(url));
    expect(hasSecret(saved)).toEqual([]);
    const name = url.slice("/uploads/".length).split("?")[0];
    expect((await prisma.upload.findUnique({ where: { name } }))?.size).toBe(
      saved.length,
    );
  });

  test("최근 24시간 사용량이 한도를 넘으면 저장 거부 — 파일·기록 모두 없음", async () => {
    const carol = (await makeUser(prisma)).id;
    await fake(carol, m.UPLOAD_QUOTA.dailyBytes - 10);
    const files = readdirSync(dir).length;
    const rows = await prisma.upload.count();
    const r = await m.saveOwnedImage(pngFile(), carol, "post");
    expect(r).toEqual({ error: expect.stringContaining("24시간") });
    expect(readdirSync(dir).length).toBe(files);
    expect(await prisma.upload.count()).toBe(rows);
  });

  test("24시간이 지난 업로드는 하루 한도에서 빠지고, 전체 한도에는 계속 포함", async () => {
    const dave = (await makeUser(prisma)).id;
    await fake(dave, m.UPLOAD_QUOTA.dailyBytes, 25);
    urlOf(await m.saveOwnedImage(pngFile(), dave, "post")); // 하루 한도는 비어 있음
    await fake(dave, m.UPLOAD_QUOTA.totalBytes, 24 * 30);
    const r = await m.saveOwnedImage(pngFile(), dave, "avatar");
    expect(r).toEqual({ error: expect.stringContaining("전체") });
  });

  test("다른 회원의 사용량은 영향 없음, 관리자 업로드는 한도 없음", async () => {
    const erin = (await makeUser(prisma)).id;
    const heavy = (await makeUser(prisma)).id;
    await fake(heavy, m.UPLOAD_QUOTA.totalBytes);
    await fake(null, m.UPLOAD_QUOTA.totalBytes * 2);
    urlOf(await m.saveOwnedImage(pngFile(), erin, "post"));
    urlOf(await m.saveOwnedImage(pngFile(), null, "admin"));
  });
});
