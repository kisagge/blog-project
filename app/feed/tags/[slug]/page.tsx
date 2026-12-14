import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTagBySlug } from "@/lib/tags";
import { countFeedsByTag, searchFeeds } from "@/lib/feeds";
import { getMemberSession, getViewerRole } from "@/lib/dal";
import { getMutedIds } from "@/lib/mutes";
import { toFeedCard } from "@/app/feed/(list)/feed-card";
import TagFeedList from "./tag-feed-list";
import { buildTagJsonLd, jsonLdHtml } from "@/lib/structured-data";
import { absoluteUrl } from "@/lib/share";
import { guardPublicAccess } from "@/lib/site-config";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  // 점검 중엔 레이아웃 가드보다 먼저 메타데이터가 만들어져 리다이렉트 응답에 제목·OG가 실렸다 → 여기서도 가드.
  await guardPublicAccess();
  const { slug } = await params;
  // Next는 [slug]를 URL 디코딩하지 않고 넘긴다(한글은 퍼센트 인코딩 상태) — getTagBySlug가
  // 내부에서 디코딩·NFC/NFD 정규화로 해소한다.
  const tag = await getTagBySlug(slug);
  if (!tag) return { title: "찾을 수 없음" };
  return {
    title: `#${tag.name}`,
    description: `‘${tag.name}’ 태그 글 모아보기`,
    alternates: {
      canonical: `/feed/tags/${encodeURIComponent(tag.slug)}`,
      // 이 태그만 구독(공개 글)
      types: {
        "application/rss+xml": `/feed/tags/${encodeURIComponent(tag.slug)}/rss.xml`,
      },
    },
    // og:image는 colocate된 opengraph-image.tsx가 동적 생성(태그명+공개 글 수).
    openGraph: {
      title: `#${tag.name}`,
      description: `‘${tag.name}’ 태그 글 모아보기`,
    },
  };
}

export default async function TagPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  // 레이아웃 가드는 페이지 렌더를 막지 못한다(레이아웃·페이지 병렬 렌더 — 리다이렉트 응답에 본문이 실림) → 페이지에서도 가드.
  await guardPublicAccess();
  const { slug } = await params;
  const tag = await getTagBySlug(slug);
  if (!tag) notFound();
  const [role, session] = await Promise.all([
    getViewerRole(),
    getMemberSession(),
  ]);
  // 회원 뷰어는 숨긴 회원의 글을 뺀다(커뮤니티·검색과 같은 기준).
  const muted = session ? await getMutedIds(session.userId) : [];
  // 첫 쪽만 읽고 나머지는 더보기로(예전엔 태그 글 전부를 한 번에 — 회원 글이 쌓일수록 커졌다).
  const [{ items: feeds, hasMore }, total] = await Promise.all([
    searchFeeds({ tag: tag.slug, role, excludeAuthorIds: muted }),
    countFeedsByTag(tag.slug, role, muted),
  ]);
  // 비공개 전용 태그(비어드민에 가시 글 0)는 존재 자체 은닉. 숨긴 회원의 글만 있어 비었으면 태그는 있다.
  if (
    total === 0 &&
    role !== "admin" &&
    (await countFeedsByTag(tag.slug, role)) === 0
  )
    notFound();

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
      {feeds.length > 0 && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: jsonLdHtml(
              buildTagJsonLd(
                tag,
                feeds.map((f) => ({
                  url: absoluteUrl(`/feed/${f.slug}`),
                  title: f.title,
                })),
              ),
            ),
          }}
        />
      )}
      <p className="mb-1 text-sm text-zinc-500">태그 · {total}편</p>
      <h1 className="mb-2 text-2xl font-semibold tracking-tight">
        #{tag.name}
      </h1>
      <p className="mb-8 text-sm">
        <a
          href={`/feed/tags/${encodeURIComponent(tag.slug)}/rss.xml`}
          className="text-zinc-500 underline hover:text-zinc-800 dark:hover:text-zinc-200"
        >
          이 태그 RSS 구독
        </a>
      </p>
      <TagFeedList
        tag={tag.slug}
        initialItems={feeds.map(toFeedCard)}
        initialHasMore={hasMore}
        linkAuthors={role !== "anon"}
      />
    </main>
  );
}
