import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import type { ViewerRole } from "@/lib/visibility";
import { makeSnippet } from "@/lib/content";
import { tagSlugVariants } from "@/lib/tags";
import { postedAt } from "@/lib/feed-dates";
import { authorScopeWhere, visibleFeedWhere } from "@/lib/feed-access";
import { ADMIN_PAGE_SIZE, pageWindow, sliceHasMore } from "@/lib/pagination";
import { createTtlCache } from "@/lib/ttl-cache";

const FEED_PAGE_SIZE = 10;

// 공개 표면의 최신순 = 게시일(publishedAt) 기준. 작성일은 예약 발행 글에서 실제 게시보다 이르다.
// 게시 글의 publishedAt은 트리거로 항상 채워지고, 같은 시각이면 작성일로 정렬을 고정한다.
export const FEED_LATEST_ORDER = [
  { publishedAt: "desc" as const },
  { createdAt: "desc" as const },
];

// 목록 카드(toFeedCard) 호환 select — searchFeeds·저장 목록 등 공용.
export const FEED_LIST_SELECT = {
  id: true, // FTS rank 재정렬·id 매핑용(toFeedCard는 무시 → 카드 출력엔 영향 없음)
  slug: true,
  title: true,
  summary: true,
  createdAt: true,
  publishedAt: true, // 카드 표시·정렬용 게시일(postedAt)
  viewCount: true,
  visibility: true,
  author: { select: { id: true, nickname: true, role: true } },
  feedTags: { select: { tag: { select: { name: true, slug: true } } } },
} as const;

// 검색 입력 상한. 검색은 누구나 부를 수 있는 서버 액션(무한 스크롤)·URL로 들어와, 수 MB 검색어가
// 수백 개 토큰의 FTS AND 식이나 본문 전체 LIKE 검색이 돼 단일 SQLite 연결을 붙잡을 수 있었다.
export const MAX_SEARCH_QUERY = 100; // 글자
export const MAX_SEARCH_TOKENS = 8; // FTS 토큰
const MAX_SKIP = 10_000; // 무한 스크롤 위치 상한(이 너머는 빈 결과)

// 페이지 위치: 음수·소수·NaN은 처음부터, 상한 너머는 상한으로.
export function safeSkip(skip: unknown): number {
  return Number.isInteger(skip) && (skip as number) >= 0
    ? Math.min(skip as number, MAX_SKIP)
    : 0;
}

// FTS5 trigram은 3자 이상 토큰만 색인/매치한다. 공백 분리 후 길이 ≥3 토큰만 채택(앞에서부터 상한까지).
// 적격 토큰이 없으면 null → 호출부가 기존 contains 경로로 폴백(2자 등 짧은 검색 보존).
function ftsTokens(term: string): string[] | null {
  const toks = term
    .split(/\s+/)
    .filter((t) => t.length >= 3)
    .slice(0, MAX_SEARCH_TOKENS);
  return toks.length ? toks : null;
}

// FTS5 MATCH 식: 각 토큰을 큰따옴표 phrase로 감싸(연산자/특수문자를 데이터로 취급)
// 내부 "는 ""로 이중화, 다중 토큰은 AND(모두 포함)로 결합.
function ftsMatchExpr(tokens: string[]): string {
  return tokens.map((t) => `"${t.replace(/"/g, '""')}"`).join(" AND ");
}

// 랭킹 후보 상한(블로그 규모). 매치가 이보다 많으면 BM25 하위(관련도 낮은) 글이 잘림(silent truncation).
const FTS_CANDIDATE_CAP = 500;

// 검색어 토큰 → BM25 관련도순 Feed.id 목록(제목>요약>본문 가중). 접근/author/tag 필터는
// 호출부 Prisma가 적용하므로 여기선 순수 매칭+랭킹만(후보 id는 비민감, 실데이터는 2단계 게이트).
async function ftsRankedIds(tokens: string[]): Promise<string[]> {
  const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(
    `SELECT f.id AS id
       FROM feed_fts
       JOIN "Feed" f ON f.rowid = feed_fts.rowid
      WHERE feed_fts MATCH ?
      ORDER BY bm25(feed_fts, 10.0, 5.0, 1.0) ASC, COALESCE(f."publishedAt", f."createdAt") DESC
      LIMIT ${FTS_CANDIDATE_CAP}`,
    ftsMatchExpr(tokens),
  );
  return rows.map((r) => r.id);
}

// 검색어가 있을 때만 결과 페이지에 본문 스니펫 부착. 본문(content)은 FEED_LIST_SELECT에
// 없으므로 페이지 슬라이스 id로만 별도 조회(최대 take+1건) → 매치 중심 발췌. N+1 아님(1쿼리).
async function withSnippets<T extends { id: string }>(
  items: T[],
  terms: string[],
): Promise<(T & { snippet?: string })[]> {
  if (terms.length === 0 || items.length === 0) return items;
  const bodies = await prisma.feed.findMany({
    where: { id: { in: items.map((i) => i.id) } },
    select: { id: true, content: true },
  });
  const bmap = new Map(bodies.map((b) => [b.id, b.content]));
  return items.map((i) => ({
    ...i,
    snippet: makeSnippet(bmap.get(i.id) ?? "", terms),
  }));
}

// 목록: 뷰어 권한으로 볼 수 있는 글(anon=전체공개, 회원=전체공개+회원공개, 관리자=비공개 포함 전부).
// 검색어(q)에 3자+ 토큰이 있으면 FTS5(trigram 부분일치 + BM25 관련도순), 그 외(빈 검색·2자)는
// 제목/내용/요약 부분일치 최신순. take+1로 다음 페이지 존재(hasMore)를 추가 쿼리 없이 판단.
export async function searchFeeds({
  q = "",
  skip: rawSkip = 0,
  take = FEED_PAGE_SIZE,
  role,
  author,
  tag,
  sort,
  excludeAuthorIds,
}: {
  q?: string;
  skip?: number;
  take?: number;
  role: ViewerRole;
  // 뷰어가 숨긴 회원의 글 제외(작성자 없는 관리자 글은 유지 — SQL NULL NOT IN은 행을 떨어뜨리므로 OR null).
  excludeAuthorIds?: string[];
  author?: "admin" | "member"; // 관리자 글(authorId null) vs 회원 글(authorId 있음)
  tag?: string; // 태그 slug 필터
  sort?: "latest" | "popular"; // 미전달=현행(FTS 관련도순·그 외 최신순), latest=최신순, popular=조회수순
}) {
  const term = q.trim().slice(0, MAX_SEARCH_QUERY);
  const skip = safeSkip(rawSkip);
  const baseWhere = {
    ...visibleFeedWhere(role), // 게시·미숨김·뷰어 가시 범위
    ...authorScopeWhere(author),
    // 태그 페이지(getFeedsByTag)와 같은 기준 — URL 인코딩·NFC/NFD 형태 모두
    ...(tag && { id: { in: await taggedFeedIds(tagSlugVariants(tag)) } }),
    ...withoutAuthors(excludeAuthorIds),
  };

  const tokens = term ? ftsTokens(term) : null;
  // 하이라이트·스니펫 토큰: FTS면 3자+ 토큰, 2자 폴백이면 검색어 전체, 빈 검색이면 없음.
  const terms = term ? (tokens ?? [term]) : [];

  // FTS 경로: 관련도순 id 후보 → 권한/필터는 Prisma가 적용 → 정렬 → 슬라이스.
  // 두 단계로 읽는다 — ① 후보 전체는 정렬에 필요한 필드만, ② 이 페이지 글만 목록 필드(작성자·태그).
  // 예전엔 후보(최대 500개) 전부를 작성자·태그까지 붙여 읽고 10개만 썼다(실측 13.9ms → 11.5ms).
  // (걸러서 정렬한 순서를 30초 캐시하는 방법도 재 봤지만, 그동안 숨김 해제·제목 수정이 검색에 늦게 반영돼 버렸다.)
  if (tokens) {
    const rankedIds = await ftsRankedIds(tokens);
    if (rankedIds.length === 0) return { items: [], hasMore: false };
    const rows = await prisma.feed.findMany({
      // AND로 — 펼쳐 넣으면 태그 필터(baseWhere.id)를 후보 id가 덮어쓴다
      where: { AND: [baseWhere, { id: { in: rankedIds } }] },
      select: { id: true, viewCount: true, publishedAt: true, createdAt: true },
    });
    if (sort === "popular") {
      rows.sort(
        (a, b) => b.viewCount - a.viewCount || +postedAt(b) - +postedAt(a),
      );
    } else if (sort === "latest") {
      rows.sort((a, b) => +postedAt(b) - +postedAt(a));
    } else {
      const order = new Map(rankedIds.map((id, i) => [id, i] as const));
      rows.sort((a, b) => order.get(a.id)! - order.get(b.id)!); // 관련도순(현행)
    }
    const orderedIds = rows.map((r) => r.id);
    const pageIds = orderedIds.slice(skip, skip + take);
    const full = new Map(
      (
        await prisma.feed.findMany({
          // 가시성 조건을 다시 건다 — 두 조회 사이에 숨겨지거나 비공개가 된 글이 새지 않게
          where: { AND: [baseWhere, { id: { in: pageIds } }] },
          select: FEED_LIST_SELECT,
        })
      ).map((f) => [f.id, f] as const),
    );
    // 두 조회 사이에 지워지거나 가려진 글은 빠진다(이 쪽이 조금 짧아질 뿐 — 다음 쪽 여부는 순서 목록으로)
    const items = pageIds.flatMap((id) => full.get(id) ?? []);
    const hasMore = orderedIds.length > skip + take;
    return { items: await withSnippets(items, terms), hasMore };
  }

  // 빈 검색어 또는 2자 폴백: 기존 contains 최신순.
  const rows = await prisma.feed.findMany({
    // 검색 OR는 AND로 묶는다 — baseWhere에도 OR(숨긴 회원 제외)가 있어, 펼쳐 넣으면 검색 OR가 그것을 덮어써
    // 2자 검색에서 숨긴 회원의 글이 다시 나왔다.
    where: {
      ...baseWhere,
      ...(term && {
        AND: [
          {
            OR: [
              { title: { contains: term } },
              { content: { contains: term } },
              { summary: { contains: term } },
            ],
          },
        ],
      }),
    },
    orderBy:
      sort === "popular"
        ? [{ viewCount: "desc" as const }, ...FEED_LATEST_ORDER]
        : FEED_LATEST_ORDER,
    select: FEED_LIST_SELECT,
    skip,
    take: take + 1,
  });
  const { items, hasMore } = sliceHasMore(rows, take);
  return { items: await withSnippets(items, terms), hasMore };
}

// 공개 인기 글: 뷰어가 볼 수 있는 게시·미숨김 글을 누적 조회수순(관리자+회원 글 모두).
// /admin/stats의 getTopFeeds와 달리 visibility를 필터해 공개 발견성 페이지에 안전하게 노출.
// 뷰어가 숨긴 회원의 글 제외 조건(작성자 없는 관리자 글은 유지 — SQL NULL NOT IN은 행을 떨어뜨리므로 OR null).
// 커뮤니티·검색만 적용되고 인기·태그·관련 글엔 숨긴 회원의 글이 그대로 보였다.
// 태그가 붙은 글 id(태그 slug의 여러 형태 중 하나라도). 태그 필터를 관계 조건(feedTags.some — EXISTS)으로 걸면,
// 운영처럼 통계(PRAGMA optimize)가 쌓인 DB에서 플래너가 글 전체(본문 overflow 페이지까지)를 훑었다
// → 태그 쪽에서 글 id를 먼저 모아 id IN으로(글 2,300개 운영형 DB 실측: 글 수 세기 9.0ms → 0.34ms, 결과 동일).
async function taggedFeedIds(slugs: string[]): Promise<string[]> {
  const rows = await prisma.feedTag.findMany({
    where: { tag: { slug: { in: slugs } } },
    select: { feedId: true },
  });
  return [...new Set(rows.map((r) => r.feedId))];
}

function withoutAuthors(ids?: string[]) {
  return ids?.length
    ? { OR: [{ authorId: null }, { authorId: { notIn: ids } }] }
    : {};
}

// 인기 글은 조회수순이라 인덱스로 정렬을 피할 수 없다(보이는 글 전체 정렬 — 글 5천에서 약 40ms 실측) → 역할별 상위
// POPULAR_CACHED개를 1분 캐시하고, 숨긴 회원 제외는 캐시 뒤에서(회원마다 달라서). 글이 바뀌는 관리자 액션·회원 글
// 삭제·게시 취소 때 clearPublicCaches()가 비운다.
const POPULAR_CACHED = 60;
export const popularFeedsCache = createTtlCache<
  Awaited<ReturnType<typeof queryTopFeeds>>
>({ name: "popular-feeds", ttlMs: 60_000, max: 4 });

function queryTopFeeds(role: ViewerRole) {
  return prisma.feed.findMany({
    where: visibleFeedWhere(role),
    orderBy: [{ viewCount: "desc" }, ...FEED_LATEST_ORDER],
    take: POPULAR_CACHED,
    select: FEED_LIST_SELECT,
  });
}

export async function getVisibleTopFeeds(
  role: ViewerRole,
  take = 20,
  excludeAuthorIds?: string[],
) {
  const top = await popularFeedsCache.getOrSet(role, () => queryTopFeeds(role));
  const excluded = new Set(excludeAuthorIds);
  return top
    .filter((f) => !f.author || !excluded.has(f.author.id))
    .slice(0, take);
}

// 아카이브(/archive)용: 블로그 본편(관리자 글 — /feed와 같은 범위)의 게시·미숨김·뷰어 가시 글 전체를 최신순.
// 연·월 그룹핑은 lib/archive. 개인 블로그 규모라 무페이지네이션, 목록 표시에 필요한 필드만.
export async function getArchiveFeeds(role: ViewerRole) {
  return prisma.feed.findMany({
    where: {
      ...visibleFeedWhere(role),
      authorId: null,
    },
    orderBy: FEED_LATEST_ORDER,
    select: { slug: true, title: true, createdAt: true, publishedAt: true },
  });
}

// 태그 RSS용: 해당 태그가 달린 게시·미숨김·뷰어 가시 글(관리자+회원) 최신순 take개.
// 태그는 전역 사전이고 인덱스(getTagsWithCounts)도 작성자 무관 집계라, 상세도 작성자 무관.
// 슬러그는 NFC·NFD 두 형태로 매칭 — NFD로 저장된 한글 태그도 NFC 요청 경로로 찾는다.
// (태그 페이지는 회원 글이 쌓여도 한 번에 다 읽지 않게 searchFeeds({ tag })로 쪽마다 — 예전엔 이 함수로 전부.)
export async function getFeedsByTag(
  slug: string,
  role: ViewerRole,
  excludeAuthorIds?: string[],
  take = FEED_PAGE_SIZE,
) {
  return prisma.feed.findMany({
    where: {
      ...visibleFeedWhere(role),
      ...withoutAuthors(excludeAuthorIds),
      id: { in: await taggedFeedIds(tagSlugVariants(slug)) },
    },
    orderBy: FEED_LATEST_ORDER,
    take,
    select: FEED_LIST_SELECT,
  });
}

// 태그의 가시 글 수(getFeedsByTag와 동일 게이팅, 행 미조회). 태그 OG 이미지·태그 페이지 글 수용.
// excludeAuthorIds: 회원 뷰어가 숨긴 회원의 글은 빼고(태그 페이지 목록과 같은 기준).
export async function countFeedsByTag(
  slug: string,
  role: ViewerRole,
  excludeAuthorIds?: string[],
): Promise<number> {
  return prisma.feed.count({
    where: {
      ...visibleFeedWhere(role),
      ...withoutAuthors(excludeAuthorIds),
      id: { in: await taggedFeedIds(tagSlugVariants(slug)) },
    },
  });
}

export type AdjacentFeed = { slug: string; title: string };

// 글 상세 이전/다음 내비: 현재 글 기준 게시일순 인접 1건씩(이전=더 오래된, 다음=더 최신).
// 뷰어 가시 범위 + 같은 작성자 분류(관리자 글↔관리자 글, 회원 글↔회원 글)로 한정.
export async function getAdjacentFeeds(
  feed: {
    id: string;
    createdAt: Date;
    publishedAt?: Date | null;
    authorId: string | null;
  },
  role: ViewerRole,
): Promise<{ prev: AdjacentFeed | null; next: AdjacentFeed | null }> {
  const base = {
    ...visibleFeedWhere(role),
    ...(feed.authorId === null
      ? { authorId: null }
      : { authorId: { not: null } }),
    id: { not: feed.id },
  } as const;
  const select = { slug: true, title: true } as const;
  const at = postedAt(feed);
  const [prev, next] = await Promise.all([
    prisma.feed.findFirst({
      where: { ...base, publishedAt: { lt: at } },
      orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
      select,
    }),
    prisma.feed.findFirst({
      where: { ...base, publishedAt: { gt: at } },
      orderBy: [{ publishedAt: "asc" }, { id: "asc" }],
      select,
    }),
  ]);
  return { prev, next };
}

export type RelatedFeed = { slug: string; title: string; viewCount: number };

// 관련 글: 현재 글과 태그를 공유하는 다른 게시·미숨김 글을 뷰어 가시 범위로 추천.
// 공유 태그 수 desc → 최신 desc 순(관련도 우선). 태그 없으면 빈 배열.
export async function getRelatedFeeds(
  feedId: string,
  tagSlugs: string[],
  role: ViewerRole,
  take = 5,
  excludeAuthorIds?: string[],
): Promise<RelatedFeed[]> {
  if (tagSlugs.length === 0) return [];
  const candidates = await prisma.feed.findMany({
    where: {
      ...visibleFeedWhere(role),
      ...withoutAuthors(excludeAuthorIds),
      id: {
        in: (await taggedFeedIds(tagSlugs)).filter((id) => id !== feedId),
      },
    },
    orderBy: FEED_LATEST_ORDER,
    take: Math.max(take * 4, 20), // 공유 태그 수로 재정렬할 후보 여유
    select: {
      slug: true,
      title: true,
      viewCount: true,
      createdAt: true,
      publishedAt: true,
      feedTags: { select: { tag: { select: { slug: true } } } },
    },
  });
  const wanted = new Set(tagSlugs);
  return candidates
    .map((f) => ({
      slug: f.slug,
      title: f.title,
      viewCount: f.viewCount,
      postedAt: postedAt(f),
      shared: f.feedTags.filter((ft) => wanted.has(ft.tag.slug)).length,
    }))
    .sort((a, b) => b.shared - a.shared || +b.postedAt - +a.postedAt)
    .slice(0, take)
    .map(({ slug, title, viewCount }) => ({ slug, title, viewCount }));
}

// 상세: slug로 단건(공개 범위 무관). 접근 제어는 호출부에서 visibility로 판정.
// cache로 감싸 같은 요청 내 중복 호출(generateMetadata + 페이지 본문)을 1회로 dedupe
export const getFeedBySlug = cache(async (slug: string) => {
  return prisma.feed.findUnique({
    where: { slug },
    include: {
      author: { select: { id: true, nickname: true, role: true } },
      feedTags: { select: { tag: { select: { name: true, slug: true } } } },
    },
  });
});

// 관리자용: 초안 포함, 최신순, 페이지 단위(기본 20). 목록 + 전체 개수 반환.
// q가 있으면 제목·슬러그 부분일치로 필터(관리자 CMS 탐색용 — 초안 포함 유지).
// 관리자 글 목록 상태 필터(?status=). 초안·예약은 발행 전(status=draft), 나머지는 게시된 글의 공개 범위.
// 예전엔 검색어·페이지만 있어 "예약된 글만"·"비공개만" 보려면 전체를 넘겨 봐야 했다.
export const ADMIN_FEED_STATUSES = {
  draft: { status: "draft", scheduledAt: null },
  scheduled: { status: "draft", scheduledAt: { not: null } },
  public: { status: "published", visibility: "public" },
  members: { status: "published", visibility: "members" },
  private: { status: "published", visibility: "private" },
} as const;
export type AdminFeedStatus = keyof typeof ADMIN_FEED_STATUSES;
export function isAdminFeedStatus(v: unknown): v is AdminFeedStatus {
  return typeof v === "string" && Object.hasOwn(ADMIN_FEED_STATUSES, v);
}

export async function getAdminFeedsPage(
  page: number,
  pageSize = ADMIN_PAGE_SIZE,
  q = "",
  status?: string, // 모르는 값은 무시(전체)
) {
  const { skip, take } = pageWindow(page, pageSize);
  const term = q.trim();
  const where = {
    authorId: null, // 관리자 CMS는 관리자 글만(회원 글 제외)
    ...(isAdminFeedStatus(status) && ADMIN_FEED_STATUSES[status]),
    ...(term && {
      OR: [{ title: { contains: term } }, { slug: { contains: term } }],
    }),
  };
  const [items, total] = await Promise.all([
    prisma.feed.findMany({
      where,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        slug: true,
        title: true,
        pinnedAt: true,
        visibility: true,
        status: true,
        scheduledAt: true,
        createdAt: true,
      },
      skip,
      take,
    }),
    prisma.feed.count({ where }),
  ]);
  return { items, total, pageSize: take };
}

// 관리자용: 공개 여부 무관 단건(id). 편집 폼 prefill용 태그 포함.
export async function getFeedById(id: string) {
  return prisma.feed.findUnique({
    where: { id },
    include: { feedTags: { select: { tag: { select: { name: true } } } } },
  });
}

// 관리자 대시보드용: 목록을 다 불러오지 않고 count로 요약.
export async function countFeeds() {
  const [total, pub, members] = await Promise.all([
    prisma.feed.count({ where: { authorId: null } }),
    prisma.feed.count({ where: { authorId: null, visibility: "public" } }),
    prisma.feed.count({ where: { authorId: null, visibility: "members" } }),
  ]);
  return { total, public: pub, members, private: total - pub - members };
}

export type FeedLinkProblem = {
  slug: string;
  problem: "missing" | "unpublished";
};

// 글 링크 점검(관리자 편집기): 없는 글, 독자가 못 여는 글(초안·예약·비공개·신고로 가림). 문제없는 slug는 빠진다.
export async function findFeedLinkProblems(
  slugs: string[],
): Promise<FeedLinkProblem[]> {
  if (slugs.length === 0) return [];
  const rows = await prisma.feed.findMany({
    where: { slug: { in: slugs } },
    select: { slug: true, status: true, visibility: true, hiddenAt: true },
  });
  const bySlug = new Map(rows.map((r) => [r.slug, r]));
  return slugs.flatMap((slug): FeedLinkProblem[] => {
    const r = bySlug.get(slug);
    if (!r) return [{ slug, problem: "missing" }];
    return r.status !== "published" ||
      r.visibility === "private" ||
      r.hiddenAt !== null
      ? [{ slug, problem: "unpublished" }]
      : [];
  });
}

// ── 상단 고정(관리자 글을 홈·피드 첫 화면 위에) ──
export const MAX_PINNED = 3;

export function countPinnedFeeds() {
  return prisma.feed.count({
    where: { authorId: null, pinnedAt: { not: null } },
  });
}

// 고정·해제. 고정은 게시된 관리자 글만, 최대 MAX_PINNED개(넘으면 안내 — 다른 글을 먼저 풀어야).
export async function setFeedPinned(
  id: string,
  pinned: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!pinned) {
    await prisma.feed.updateMany({ where: { id }, data: { pinnedAt: null } });
    return { ok: true };
  }
  return prisma.$transaction(async (tx) => {
    const n = await tx.feed.count({
      where: { authorId: null, pinnedAt: { not: null }, id: { not: id } },
    });
    if (n >= MAX_PINNED)
      return {
        ok: false as const,
        error: `상단 고정은 ${MAX_PINNED}개까지입니다. 다른 글의 고정을 먼저 풀어 주세요.`,
      };
    const { count } = await tx.feed.updateMany({
      where: { id, authorId: null, status: "published" },
      data: { pinnedAt: new Date() },
    });
    return count === 1
      ? { ok: true as const }
      : { ok: false as const, error: "게시된 글만 고정할 수 있습니다." };
  });
}

// 뷰어가 볼 수 있는 고정 글(최근 고정 순). 홈·피드 첫 화면 위 "고정된 글".
export function getPinnedFeeds(role: ViewerRole) {
  return prisma.feed.findMany({
    where: {
      ...visibleFeedWhere(role),
      authorId: null,
      pinnedAt: { not: null },
    },
    // 같은 순간에 고정된 글도 순서가 흔들리지 않게 id로 동점 정리
    orderBy: [{ pinnedAt: "desc" }, { id: "desc" }],
    take: MAX_PINNED,
    select: { slug: true, title: true, summary: true },
  });
}
