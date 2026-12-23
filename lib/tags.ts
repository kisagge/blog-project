import "server-only";
import { cache } from "react";
import { createTtlCache } from "@/lib/ttl-cache";
import { prisma } from "@/lib/prisma";
import type { ViewerRole } from "@/lib/visibility";
import { authorScopeWhere, visibleFeedWhere } from "@/lib/feed-access";

const MAX_TAGS = 5; // 글당 최대 태그 수
const MAX_TAG_LEN = 20; // 태그 1개 최대 길이

// 정규화 슬러그: trim → 유니코드 NFC → 소문자 → 내부 공백을 하이픈으로 → 연속/양끝 하이픈 정리.
// 한글 등 비ASCII는 보존(제거하지 않음). NFC 정규화로 자모 분해형(NFD, 예: macOS 입력)도
// 합성형으로 통일 — Next가 요청 경로를 NFC로 정규화하므로 저장 슬러그도 NFC여야 조회가 맞는다.
export function slugifyTag(name: string): string {
  return name
    .trim()
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// 슬러그 조회용 정규화 변형. (1) Next는 동적 [slug] 파라미터를 URL 디코딩하지 않고
// 넘기므로(한글 등 비ASCII는 퍼센트 인코딩 상태로 도착) 먼저 디코딩하고, (2) NFC·NFD를
// 함께 반환해 NFD로 저장된 레거시 슬러그도 마이그레이션 없이 매칭한다. 잘못된 인코딩이면 원본 유지.
export function tagSlugVariants(slug: string): string[] {
  let decoded = slug;
  try {
    decoded = decodeURIComponent(slug);
  } catch {
    // 퍼센트 외 '%' 포함 등 잘못된 인코딩 → 원본 사용
  }
  const nfc = decoded.normalize("NFC");
  const nfd = decoded.normalize("NFD");
  return nfc === nfd ? [nfc] : [nfc, nfd];
}

// 콤마 구분 입력 → 표시명 배열. slug 기준 중복 제거, 빈/초과길이 제외, 최대 MAX_TAGS개로 잘라냄.
export function parseTags(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const name = part.trim();
    if (!name || name.length > MAX_TAG_LEN) continue;
    const slug = slugifyTag(name);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    out.push(name);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

// 태그 인덱스용: 뷰어가 볼 수 있는 게시·미숨김 글이 1개 이상인 태그만 글 수와 함께.
// (비공개/숨김 전용 태그는 집계에서 빠져 빈 결과로 가는 링크를 만들지 않음.) 글 수 내림차순.
export async function getTagsWithCounts(
  role: ViewerRole,
  opts?: { author?: "admin" | "member"; limit?: number },
): Promise<{ name: string; slug: string; count: number }[]> {
  const grouped = await prisma.feedTag.groupBy({
    by: ["tagId"],
    where: {
      feed: {
        ...visibleFeedWhere(role),
        // 커뮤니티(회원 글) 등 작성자 스코프 한정용. 미전달이면 전체.
        ...authorScopeWhere(opts?.author),
      },
    },
    _count: { _all: true },
  });
  if (grouped.length === 0) return [];
  const tags = await prisma.tag.findMany({
    where: { id: { in: grouped.map((g) => g.tagId) } },
    select: { id: true, name: true, slug: true },
  });
  const countByTag = new Map(grouped.map((g) => [g.tagId, g._count._all]));
  const sorted = tags
    .map((t) => ({
      name: t.name,
      slug: t.slug,
      count: countByTag.get(t.id) ?? 0,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ko"));
  return opts?.limit ? sorted.slice(0, opts.limit) : sorted;
}

// 태그 글 수(역할별) 캐시 — 태그 화면(/feed/tags)·검색이 함께 쓴다. 예전엔 태그 화면이 방문마다 전체를 다시 셌다
// (검색만 캐시). 관리자 글 저장·삭제·태그 변경·예약 발행 때 clearPublicCaches()로 바로 비우고, 회원 글 변동은
// 1분 안에 반영(이름 붙은 캐시라 프로세스 전역 — 비우는 쪽과 읽는 쪽이 같은 캐시).
export const tagCountsCache = createTtlCache<
  Awaited<ReturnType<typeof getTagsWithCounts>>
>({ name: "tag-counts", ttlMs: 60_000, max: 4 });

export function getCachedTagsWithCounts(role: ViewerRole) {
  return tagCountsCache.getOrSet(role, () => getTagsWithCounts(role));
}

// 커뮤니티 상단 태그 칩(회원 글 태그 상위 12개). 방문마다 전체 태그를 집계하던 것을 역할별 1분 캐시로 —
// 칩의 글 수가 잠깐 늦게 바뀌는 정도라 즉시 비우지 않는다(이름 붙은 캐시라 프로세스 전역).
const communityChips = createTtlCache<
  Awaited<ReturnType<typeof getTagsWithCounts>>
>({ name: "community-tag-chips", ttlMs: 60_000, max: 4 });
export const COMMUNITY_TAG_LIMIT = 12;

export function getCommunityTagChips(role: ViewerRole) {
  return communityChips.getOrSet(role, () =>
    getTagsWithCounts(role, { author: "member", limit: COMMUNITY_TAG_LIMIT }),
  );
}

// 슬러그 → 태그(표시명). 없으면 null. 태그 전용 라우트 제목용.
async function getTagBySlugUncached(
  slug: string,
): Promise<{ name: string; slug: string } | null> {
  return prisma.tag.findFirst({
    where: { slug: { in: tagSlugVariants(slug) } },
    select: { name: true, slug: true },
  });
}

// sitemap용: 전체공개 글이 1개 이상인 태그 슬러그(비로그인 색인 대상).
// 회원 글은 항상 members-only라 visibility:"public" 필터가 이미 제외 → 태그 전용
// 라우트(작성자 무관·가시성 게이트)와 정합.
export async function getPublicTagSlugs(): Promise<string[]> {
  const grouped = await prisma.feedTag.groupBy({
    by: ["tagId"],
    where: {
      feed: visibleFeedWhere("anon"),
    },
  });
  if (grouped.length === 0) return [];
  const tags = await prisma.tag.findMany({
    where: { id: { in: grouped.map((g) => g.tagId) } },
    select: { slug: true },
  });
  return tags.map((t) => t.slug);
}

type TagDb = Pick<typeof prisma, "feedTag" | "tag">;

// 한 글의 태그를 주어진 집합으로 교체. Tag는 slug로 upsert, FeedTag는 전량 삭제 후 재생성.
// db를 넘기면 호출부 트랜잭션 안에서(글 저장과 함께 원자적으로), 없으면 자체 트랜잭션으로.
export async function setFeedTags(
  feedId: string,
  tagNames: string[],
  db?: TagDb,
): Promise<void> {
  const names = parseTags(tagNames.join(",")); // 방어적 재정규화
  const replace = async (tx: TagDb) => {
    await tx.feedTag.deleteMany({ where: { feedId } });
    for (const name of names) {
      const tag = await tx.tag.upsert({
        where: { slug: slugifyTag(name) },
        create: { name, slug: slugifyTag(name) },
        update: {}, // 표시명은 최초 등록값 유지(경합 회피)
      });
      await tx.feedTag.create({ data: { feedId, tagId: tag.id } });
    }
  };
  if (db) await replace(db);
  else await prisma.$transaction(replace);
}

// 태그 slug 조회 — 같은 요청 안(generateMetadata + 페이지 등)의 중복 조회를 1회로(React cache).
export const getTagBySlug = cache(getTagBySlugUncached);
