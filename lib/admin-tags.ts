import "server-only";
import { prisma } from "@/lib/prisma";
import { ADMIN_PAGE_SIZE, pageWindow } from "@/lib/pagination";
import { slugifyTag } from "@/lib/tags";
import type { Result, ValueResult } from "@/lib/result";

// 관리자 태그 관리: 목록(전체 글 기준 개수)·이름 변경·합치기·삭제·글 없는 태그 정리.
// 태그는 글 저장 때 자동 생성되고 지워지지 않아, 오타·표기 흔들림("Next.js"/"nextjs")과 빈 태그가 쌓인다.

const MAX_TAG_LEN = 20; // lib/tags parseTags와 같은 한도

// 관리자 목록: 글 수(초안·숨김·회원 글 포함 전체) 내림차순, 같으면 이름순. q는 이름·slug 부분일치.
export async function listTagsAdmin(
  page: number,
  q = "",
  pageSize = ADMIN_PAGE_SIZE,
) {
  const { skip, take } = pageWindow(page, pageSize);
  const term = q.trim();
  const where = term
    ? { OR: [{ name: { contains: term } }, { slug: { contains: term } }] }
    : {};
  const [rows, total] = await Promise.all([
    prisma.tag.findMany({
      where,
      orderBy: [{ feedTags: { _count: "desc" } }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        slug: true,
        _count: { select: { feedTags: true } },
      },
      skip,
      take,
    }),
    prisma.tag.count({ where }),
  ]);
  return {
    items: rows.map((t) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      count: t._count.feedTags,
    })),
    total,
    pageSize: take,
  };
}

// 글 없는 태그 수(정리 버튼 표시용).
export function countUnusedTags(): Promise<number> {
  return prisma.tag.count({ where: { feedTags: { none: {} } } });
}

function validName(raw: string): { name: string } | { error: string } {
  const name = raw.trim();
  if (!name) return { error: "태그 이름을 입력하세요." };
  if (name.includes(",")) return { error: "쉼표는 쓸 수 없습니다." };
  if (name.length > MAX_TAG_LEN)
    return { error: `${MAX_TAG_LEN}자 이하로 입력하세요.` };
  if (!slugifyTag(name)) return { error: "태그 이름을 입력하세요." };
  return { name };
}

// 이름 변경. slug가 그대로면 표시명만, 바뀌면 이름·slug 함께(글 연결은 유지).
// 바뀐 slug가 다른 태그와 겹치면 거부 — 그건 이름 변경이 아니라 합치기다.
export async function renameTag(id: string, rawName: string): Promise<Result> {
  const v = validName(rawName);
  if ("error" in v) return { ok: false, error: v.error };
  const slug = slugifyTag(v.name);
  const clash = await prisma.tag.findUnique({
    where: { slug },
    select: { id: true },
  });
  if (clash && clash.id !== id)
    return {
      ok: false,
      error: "이미 있는 태그입니다. 합치려면 ‘합치기’를 사용하세요.",
    };
  const res = await prisma.tag.updateMany({
    where: { id },
    data: { name: v.name, slug },
  });
  return res.count === 1
    ? { ok: true }
    : { ok: false, error: "태그를 찾을 수 없습니다." };
}

// 합치기: 원본 태그의 글을 대상 태그(이름 → slug로 찾음)로 옮기고 원본 삭제. 이미 둘 다 붙은 글은 하나로.
export async function mergeTag(
  sourceId: string,
  targetName: string,
): Promise<ValueResult<{ moved: number; into: string }>> {
  const target = await prisma.tag.findUnique({
    where: { slug: slugifyTag(targetName) },
    select: { id: true, name: true },
  });
  if (!target) return { ok: false, error: "합칠 태그를 찾을 수 없습니다." };
  if (target.id === sourceId)
    return { ok: false, error: "같은 태그로는 합칠 수 없습니다." };
  return prisma.$transaction(async (tx) => {
    const src = await tx.tag.findUnique({
      where: { id: sourceId },
      select: { feedTags: { select: { feedId: true } } },
    });
    if (!src) return { ok: false, error: "태그를 찾을 수 없습니다." } as const;
    const has = new Set(
      (
        await tx.feedTag.findMany({
          where: { tagId: target.id },
          select: { feedId: true },
        })
      ).map((x) => x.feedId),
    );
    const toAdd = src.feedTags.filter((x) => !has.has(x.feedId));
    if (toAdd.length > 0)
      await tx.feedTag.createMany({
        data: toAdd.map((x) => ({ feedId: x.feedId, tagId: target.id })),
      });
    await tx.tag.delete({ where: { id: sourceId } }); // 원본 연결은 Cascade로 함께 삭제
    return {
      ok: true,
      value: { moved: src.feedTags.length, into: target.name },
    } as const;
  });
}

// 삭제: 글에서 떼어 냄(글은 그대로, FeedTag는 Cascade).
export async function deleteTag(
  id: string,
): Promise<ValueResult<{ name: string; feeds: number }>> {
  const t = await prisma.tag.findUnique({
    where: { id },
    select: { name: true, _count: { select: { feedTags: true } } },
  });
  if (!t) return { ok: false, error: "태그를 찾을 수 없습니다." };
  await prisma.tag.delete({ where: { id } });
  return { ok: true, value: { name: t.name, feeds: t._count.feedTags } };
}

// 글 없는 태그 일괄 삭제. 지운 개수 반환.
export async function deleteUnusedTags(): Promise<number> {
  const res = await prisma.tag.deleteMany({
    where: { feedTags: { none: {} } },
  });
  return res.count;
}
