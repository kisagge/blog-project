import "server-only";
import { mkdir, rename } from "fs/promises";
import { dirname } from "path";
import { prisma } from "@/lib/prisma";
import { UPLOAD_URL_RE } from "@/lib/upload";
import { hiddenUploadPath, uploadPath } from "@/lib/save-image";
import { imageUrls } from "@/lib/member-images";

// 신고로 가린 회원 글의 이미지. 업로드 이미지는 nginx가 디스크에서 바로 내줘(location /uploads/) 글을 가려도
// 주소만 알면 계속 열렸다 → 가리면 파일을 공개 폴더 밖(<UPLOAD_DIR>-hidden)으로 옮기고, 되살리면 제자리로.
// 관리자는 가린 글 상세에서 /admin/hidden-uploads/<이름>으로 본다(app/admin/hidden-uploads).
// 이미 받아 간 사람의 브라우저 캐시(최대 30일)는 서버에서 지울 수 없다.

// 본문의 업로드 이미지 파일 이름(중복 제거).
function uploadNames(markdown: string): string[] {
  const names = new Set<string>();
  for (const url of imageUrls(markdown)) {
    const name = UPLOAD_URL_RE.exec(url)?.[1];
    if (name) names.add(name);
  }
  return [...names];
}

// 이 글 말고도 공개된 곳(다른 미숨김 글·미숨김 댓글·아바타·시리즈·소개)에서 쓰는지 — 옮기면 그쪽이 깨진다.
async function usedElsewhere(name: string, feedId: string): Promise<boolean> {
  const needle = `/uploads/${name}`;
  const [row] = await prisma.$queryRaw<{ ref: number | bigint }[]>`
    SELECT (
      EXISTS (SELECT 1 FROM "Feed" WHERE "id" <> ${feedId} AND "hiddenAt" IS NULL
              AND (instr("content", ${needle}) > 0 OR instr(IFNULL("summary", ''), ${needle}) > 0))
      OR EXISTS (SELECT 1 FROM "Comment" WHERE "hiddenAt" IS NULL AND instr("content", ${needle}) > 0)
      OR EXISTS (SELECT 1 FROM "User" WHERE instr(IFNULL("avatarUrl", ''), ${needle}) > 0)
      OR EXISTS (SELECT 1 FROM "Series" WHERE instr(IFNULL("description", ''), ${needle}) > 0)
      OR EXISTS (SELECT 1 FROM "SiteConfig" WHERE instr("aboutContent", ${needle}) > 0)
    ) AS ref`;
  return Number(row?.ref ?? 0) === 1;
}

// 파일 옮기기 — 옮겼으면 true, 원본이 없으면(이미 옮김·지워짐) false.
async function move(from: string, to: string): Promise<boolean> {
  try {
    await mkdir(dirname(to), { recursive: true });
    await rename(from, to);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw e;
  }
}

// 가린 회원 글의 이미지를 공개 폴더 밖으로(옮긴 수). 작성자가 글 이미지로 올린 것(Upload kind "post")만 —
// 관리자 업로드·아바타·남의 파일은 건드리지 않는다. 다른 공개된 곳에서도 쓰는 파일은 그대로.
export async function hideFeedImages(feedId: string): Promise<number> {
  const feed = await prisma.feed.findUnique({
    where: { id: feedId },
    select: { authorId: true, content: true },
  });
  if (!feed?.authorId) return 0;
  const names = uploadNames(feed.content);
  if (names.length === 0) return 0;
  const owned = await prisma.upload.findMany({
    where: { name: { in: names }, ownerId: feed.authorId, kind: "post" },
    select: { name: true },
  });
  let moved = 0;
  for (const { name } of owned) {
    if (await usedElsewhere(name, feedId)) continue;
    if (await move(uploadPath(name), hiddenUploadPath(name))) moved++;
  }
  return moved;
}

// 숨김 해제: 이 글의 이미지 중 옮겨 둔 것을 제자리로(되돌린 수).
export async function restoreFeedImages(feedId: string): Promise<number> {
  const feed = await prisma.feed.findUnique({
    where: { id: feedId },
    select: { content: true },
  });
  if (!feed) return 0;
  let moved = 0;
  for (const name of uploadNames(feed.content))
    if (await move(hiddenUploadPath(name), uploadPath(name))) moved++;
  return moved;
}

// 정리 작업(하루 1회): 이미 가려진 회원 글의 이미지가 공개 폴더에 남아 있으면 옮긴다 — 이 기능 전에 가린 글,
// 숨김 때 옮기기가 실패한 글. 가린 글은 적어 훑는 비용이 작다.
export async function sweepHiddenFeedImages(): Promise<number> {
  const hidden = await prisma.feed.findMany({
    where: { hiddenAt: { not: null }, authorId: { not: null } },
    select: { id: true },
  });
  let moved = 0;
  for (const { id } of hidden) moved += await hideFeedImages(id);
  return moved;
}
