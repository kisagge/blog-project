import "server-only";
import { readdir, stat, unlink } from "fs/promises";
import { join } from "path";
import { prisma } from "@/lib/prisma";
import { uploadPath } from "@/lib/save-image";
import { DAY_MS } from "@/lib/kst";

// 고아 업로드 정리. 업로드했지만 글을 저장하지 않았거나(작성 취소), 본문에서 이미지를 지운 경우 파일이 남는다.
// 어떤 콘텐츠도 참조하지 않고 유예 기간이 지난 파일만 지운다 — 유예는 작성 중 초안(localStorage, 최대 7일)이
// 아직 저장 전에 참조하는 이미지를 지우지 않도록 넉넉하게.
export const ORPHAN_GRACE_DAYS = 30;

// 업로드 이름 형식(uuid.확장자). 이 형식이 아닌 파일(.gitkeep 등)은 건드리지 않는다.
const NAME_RE = /^[0-9a-f-]{36}\.(?:jpg|png|webp)$/;
// 이 파일을 참조하는 텍스트가 하나라도 있는지(글 본문·요약, 수정 이력 — 되돌리기에 필요, 아바타, 댓글,
// 시리즈 설명, 소개). 파일 하나를 지울 때용(소유 업로드 삭제) — 여러 파일은 referencedAmong(한 번 훑기).
export async function isReferenced(name: string): Promise<boolean> {
  const needle = `/uploads/${name}`;
  const [row] = await prisma.$queryRaw<{ ref: number | bigint }[]>`
    SELECT (
      EXISTS (SELECT 1 FROM "Feed" WHERE instr("content", ${needle}) > 0 OR instr(IFNULL("summary", ''), ${needle}) > 0)
      OR EXISTS (SELECT 1 FROM "FeedRevision" WHERE instr("content", ${needle}) > 0 OR instr(IFNULL("summary", ''), ${needle}) > 0)
      OR EXISTS (SELECT 1 FROM "User" WHERE instr(IFNULL("avatarUrl", ''), ${needle}) > 0)
      OR EXISTS (SELECT 1 FROM "Comment" WHERE instr("content", ${needle}) > 0)
      OR EXISTS (SELECT 1 FROM "Series" WHERE instr(IFNULL("description", ''), ${needle}) > 0)
      OR EXISTS (SELECT 1 FROM "SiteConfig" WHERE instr("aboutContent", ${needle}) > 0)
    ) AS ref`;
  return Number(row?.ref ?? 0) === 1;
}

// 본문 속 업로드 주소에서 파일 이름 뽑기(isReferenced의 instr("/uploads/<이름>")과 같은 기준 — 마크다운·평문·절대 주소 모두).
const UPLOAD_REF_RE = /\/uploads\/([0-9a-f-]{36}\.(?:jpg|png|webp))/g;
const SCAN_BATCH = 500;

// 후보 중 어딘가에서 참조하는 이름. 예전엔 후보마다 isReferenced(모든 본문을 instr로 한 번씩)라 비용이
// "파일 수 × 본문 전체"로 커졌다(후보 300·글 2천·댓글 2만에서 2.3초 — better-sqlite3는 동기라 그동안 다른 요청이 멈춤).
// 이제 텍스트 칸을 id 순서로 SCAN_BATCH씩 한 번만 읽어 이름을 모은다(메모리엔 한 묶음씩만). 후보를 다 찾으면 멈춘다.
async function referencedAmong(candidates: Set<string>): Promise<Set<string>> {
  const found = new Set<string>();
  const collect = (...texts: (string | null)[]) => {
    for (const t of texts)
      if (t)
        for (const m of t.matchAll(UPLOAD_REF_RE))
          if (candidates.has(m[1])) found.add(m[1]);
  };
  const done = () => found.size === candidates.size;
  // id 커서로 묶음씩(skip 없이 — 뒤로 갈수록 느려지지 않게). 대상 테이블의 id는 모두 문자열(uuid).
  type Page = { take: number; skip?: number; cursor?: { id: string } };
  async function scan<T extends { id: string }>(
    page: (args: Page) => Promise<T[]>,
    texts: (row: T) => (string | null)[],
  ) {
    let after: string | undefined;
    while (!done()) {
      const rows = await page(
        after
          ? { take: SCAN_BATCH, skip: 1, cursor: { id: after } }
          : { take: SCAN_BATCH },
      );
      for (const r of rows) collect(...texts(r));
      if (rows.length < SCAN_BATCH) return;
      after = rows[rows.length - 1].id;
    }
  }
  const byId = { orderBy: { id: "asc" as const } };
  await scan(
    (pg) =>
      prisma.feed.findMany({
        select: { id: true, content: true, summary: true },
        ...byId,
        ...pg,
      }),
    (r) => [r.content, r.summary],
  );
  await scan(
    (pg) =>
      prisma.feedRevision.findMany({
        select: { id: true, content: true, summary: true },
        ...byId,
        ...pg,
      }),
    (r) => [r.content, r.summary],
  );
  await scan(
    (pg) =>
      prisma.comment.findMany({
        select: { id: true, content: true },
        ...byId,
        ...pg,
      }),
    (r) => [r.content],
  );
  await scan(
    (pg) =>
      prisma.user.findMany({
        where: { avatarUrl: { not: null } },
        select: { id: true, avatarUrl: true },
        ...byId,
        ...pg,
      }),
    (r) => [r.avatarUrl],
  );
  await scan(
    (pg) =>
      prisma.series.findMany({
        select: { id: true, description: true },
        ...byId,
        ...pg,
      }),
    (r) => [r.description],
  );
  if (!done()) {
    const site = await prisma.siteConfig.findMany({
      select: { aboutContent: true },
    });
    for (const c of site) collect(c.aboutContent);
  }
  return found;
}

export async function pruneOrphanUploads(
  now: Date = new Date(),
  dir: string = uploadPath(""),
): Promise<{ deleted: number }> {
  return (await pruneOrphanUploadsIn(now, [dir]))[0];
}

// 여러 폴더(공개 업로드 + 가린 글 이미지)를 한 번에 — 후보를 모아 본문은 한 번만 훑는다(폴더마다 따로 훑던 것).
// 결과는 폴더 순서대로.
export async function pruneOrphanUploadsIn(
  now: Date,
  dirs: string[],
): Promise<{ deleted: number }[]> {
  // 유예 기간이 지난 파일만 후보 → 후보가 없으면 DB를 보지 않는다.
  const cutoff = now.getTime() - ORPHAN_GRACE_DAYS * DAY_MS;
  const perDir: string[][] = [];
  for (const dir of dirs) {
    let files: string[];
    try {
      files = (await readdir(dir)).filter((f) => NAME_RE.test(f));
    } catch {
      perDir.push([]); // 폴더가 아직 없음
      continue;
    }
    const old: string[] = [];
    for (const name of files)
      if ((await stat(join(dir, name))).mtimeMs < cutoff) old.push(name);
    perDir.push(old);
  }
  const candidates = new Set(perDir.flat());
  if (candidates.size === 0) return dirs.map(() => ({ deleted: 0 }));
  const referenced = await referencedAmong(candidates);
  const results: { deleted: number }[] = [];
  for (const [i, dir] of dirs.entries()) {
    let deleted = 0;
    for (const name of perDir[i]) {
      if (referenced.has(name)) continue;
      await unlink(join(dir, name));
      await prisma.upload.deleteMany({ where: { name } });
      deleted++;
    }
    results.push({ deleted });
  }
  return results;
}
