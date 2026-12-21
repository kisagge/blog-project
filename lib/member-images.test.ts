// 회원 글 이미지: 본인이 이 사이트에 올린 파일만. 다른 사이트 이미지는 독자의 IP·기기 정보를 그 서버로 넘기고,
// 신고 검토 뒤 그림을 바꿔치기할 수 있었다.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";
import { makeUser } from "@/lib/test-factories";

type Prisma = (typeof import("@/lib/prisma"))["prisma"];
let prisma: Prisma;
let cleanup: () => Promise<void>;
let m: typeof import("@/lib/member-images");
let me: string;
let other: string;
const MINE = "11111111-1111-1111-1111-111111111111.png";
const THEIRS = "22222222-2222-2222-2222-222222222222.png";
const ADMIN = "33333333-3333-3333-3333-333333333333.jpg";
const MY_AVATAR = "55555555-5555-5555-5555-555555555555.png";

beforeAll(async () => {
  const db = await setupTestDb();
  prisma = db.prisma as Prisma;
  cleanup = db.cleanup;
  m = await import("@/lib/member-images");
  me = (await makeUser(prisma)).id;
  other = (await makeUser(prisma)).id;
  await prisma.upload.createMany({
    data: [
      { name: MINE, ownerId: me, kind: "post" },
      { name: THEIRS, ownerId: other, kind: "post" },
      { name: ADMIN, ownerId: null, kind: "admin" },
      { name: MY_AVATAR, ownerId: me, kind: "avatar" },
    ],
  });
});
afterAll(async () => {
  await cleanup();
});

describe("imageUrls", () => {
  test("본문 이미지(인라인·참조식)만 — 코드 블록·인라인 코드·링크는 이미지가 아님", () => {
    const md = [
      "![a](/uploads/x.png?w=1&h=1)",
      "![b][ref]",
      "[링크](https://example.com/page)",
      "`![코드](https://evil.example/a.png)`",
      "```",
      "![블록](https://evil.example/b.png)",
      "```",
      "[ref]: https://img.example/c.png",
    ].join("\n\n");
    expect(m.imageUrls(md)).toEqual([
      "/uploads/x.png?w=1&h=1",
      "https://img.example/c.png",
    ]);
  });
});

describe("checkMemberImages", () => {
  test("본인 업로드만이면 통과(이미지가 없어도)", async () => {
    expect(
      await m.checkMemberImages(me, `![내 사진](/uploads/${MINE}?w=10&h=10)`),
    ).toBeNull();
    expect(await m.checkMemberImages(me, "그림 없는 글")).toBeNull();
  });

  test.each([
    ["다른 사이트 이미지", "![x](https://evil.example/track.png)"],
    ["프로토콜 상대 주소", "![x](//evil.example/track.png)"],
    ["남의 업로드", `![x](/uploads/${THEIRS})`],
    ["관리자 업로드", `![x](/uploads/${ADMIN})`],
    ["없는 업로드", "![x](/uploads/44444444-4444-4444-4444-444444444444.png)"],
    // 아바타 파일은 아바타를 바꾸면 지워져 글 속 그림이 깨진다 — 글 이미지는 '이미지 첨부'로 올린 것만
    ["내 아바타 파일", `![x](/uploads/${MY_AVATAR})`],
    ["참조식 외부 이미지", "![x][r]\n\n[r]: https://evil.example/r.png"],
  ])("거부: %s", async (_, md) => {
    expect(await m.checkMemberImages(me, md)).toBe(m.MEMBER_IMAGE_ERROR);
  });
});
