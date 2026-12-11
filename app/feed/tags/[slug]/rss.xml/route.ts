import { getTagBySlug } from "@/lib/tags";
import { getFeedsByTag } from "@/lib/feeds";
import { SITE_ORIGIN } from "@/lib/share";
import { prisma } from "@/lib/prisma";
import { renderRssFeed, rssCache, rssResponse } from "@/lib/rss";
import { markdownToFeedHtml } from "@/lib/rss-content";
import { getPublicEnabled, maintenanceResponse } from "@/lib/site-config";
import { postedAt } from "@/lib/feed-dates";

// 태그별 RSS 2.0 피드(본문 전문 포함). 관심 주제만 구독할 수 있게(전체·시리즈 RSS만 있었다).
// 공개 글만(피드 리더는 비로그인 → anon 범위), 최신 20개. 없는 태그·공개 글 0개 태그는 404(태그 페이지와 같은 기준).
export const dynamic = "force-dynamic";

const TAG_RSS_LIMIT = 20;

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  if (!(await getPublicEnabled())) return maintenanceResponse();
  const { slug } = await params;
  // Next는 [slug]를 디코딩하지 않고 넘긴다 — getTagBySlug가 디코딩·정규화로 해소.
  const tag = await getTagBySlug(slug);
  if (!tag) return new Response("Not found", { status: 404 });
  const xml = await rssCache.getOrSet(`tag:${tag.slug}`, () =>
    buildTagRss(tag),
  );
  return xml === null
    ? new Response("Not found", { status: 404 })
    : rssResponse(xml);
}

async function buildTagRss(tag: {
  name: string;
  slug: string;
}): Promise<string | null> {
  const posts = (await getFeedsByTag(tag.slug, "anon")).slice(0, TAG_RSS_LIMIT);
  if (posts.length === 0) return null;

  // 목록 select엔 본문이 없어 이미 가시성 필터를 통과한 id로만 본문을 1쿼리 조회.
  const bodies = new Map(
    (
      await prisma.feed.findMany({
        where: { id: { in: posts.map((p) => p.id) } },
        select: { id: true, content: true },
      })
    ).map((b) => [b.id, b.content]),
  );
  const tagPath = `/feed/tags/${encodeURIComponent(tag.slug)}`;

  return renderRssFeed({
    title: `#${tag.name} · BY Playground`,
    link: `${SITE_ORIGIN}${tagPath}`,
    description: `‘${tag.name}’ 태그 글`,
    selfUrl: `${SITE_ORIGIN}${tagPath}/rss.xml`,
    items: await Promise.all(
      posts.map(async (p) => ({
        title: p.title,
        url: `${SITE_ORIGIN}/feed/${p.slug}`,
        pubDate: postedAt(p),
        description: p.summary ?? undefined,
        contentHtml: await markdownToFeedHtml(
          bodies.get(p.id) ?? "",
          SITE_ORIGIN,
        ),
      })),
    ),
  });
}
