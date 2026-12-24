import Link from "next/link";
import { notFound } from "next/navigation";
import {
  getFeedBySlug,
  getRelatedFeeds,
  getAdjacentFeeds,
  searchFeeds,
} from "@/lib/feeds";
import { getViewerRole, getSession, isBlockedMember } from "@/lib/dal";
import { getMutedIds } from "@/lib/mutes";
import { getAdminNickname } from "@/lib/admin-user";
import { feedDetailView } from "@/lib/feed-access";
import FeedArticle from "@/app/feed/feed-article";
import FeedEngagement from "@/app/feed/feed-engagement";
import RelatedFeeds from "@/app/feed/related-feeds";
import PrevNextNav from "@/app/feed/prev-next-nav";
import SeriesNav from "@/app/feed/series-nav";
import { getSeriesContext } from "@/lib/series";
import ReadingProgressBar from "@/app/feed/reading-progress-bar";
import BackToTopButton from "@/app/feed/back-to-top-button";
import MemberGate from "@/app/member-gate";
import ViewTracker from "@/app/view-tracker";
import ReadTracker from "@/app/feed/read-tracker";
import ShareBar from "@/app/share-bar";
import ReportButton from "@/app/report/report-button";
import AdminModerationButton from "@/app/feed/admin-moderation-button";
import DeletePostButton from "@/app/account/posts/delete-post-button";
import { absoluteUrl, firstContentImage, toAbsolute } from "@/lib/share";
import { buildFeedJsonLd, jsonLdHtml } from "@/lib/structured-data";
import { guardPublicAccess } from "@/lib/site-config";
import AdminPostTools from "@/app/feed/admin-post-tools";
import UnpublishPostButton from "@/app/account/posts/unpublish-post-button";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  // 점검 중엔 레이아웃 가드보다 먼저 메타데이터가 만들어져 리다이렉트 응답에 제목·OG가 실렸다 → 여기서도 가드.
  await guardPublicAccess();
  const { slug } = await params;
  const [feed, role, session] = await Promise.all([
    getFeedBySlug(slug),
    getViewerRole(),
    getSession(),
  ]);
  const view = feed ? feedDetailView(feed, role, session) : "not-found";
  if (!feed || view === "not-found") return { title: "찾을 수 없음" };
  if (view === "draft-preview") return { title: feed.title }; // 본인 임시저장
  const description =
    view === "ok" ? feed.summary?.trim() || undefined : undefined;
  // 회원공개 글을 비회원이 보면 본문은 가입 안내뿐 — 제목도 가린다(공유 카드·탭 제목으로 새지 않게,
  // og:image·던파·프로필 메타데이터와 같은 기준).
  const title = view === "members-only" ? "회원 전용 글" : feed.title;
  // og:image는 파일 기반 opengraph-image.tsx가 동적 생성(전체공개 글만 제목 노출).
  return {
    title,
    description,
    // 명시적 canonical로 ?c=·?sort= 쿼리 중복 인덱싱 방지(metadataBase가 절대화).
    alternates: { canonical: `/feed/${slug}` },
    openGraph: { type: "article", title, description },
    // 회원공개 글을 비회원(=크롤러)이 보면 가입 안내 게이트뿐 — 색인 제외.
    ...(view === "members-only" && { robots: { index: false } }),
  };
}

export default async function FeedDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ sort?: string; c?: string }>;
}) {
  // 레이아웃 가드는 페이지 렌더를 막지 못한다(레이아웃·페이지 병렬 렌더 — 리다이렉트 응답에 본문이 실림) → 페이지에서도 가드.
  await guardPublicAccess();
  const { slug } = await params;
  const [feed, role, session] = await Promise.all([
    getFeedBySlug(slug),
    getViewerRole(),
    getSession(),
  ]);
  if (!feed) notFound();
  const view = feedDetailView(feed, role, session);
  // 작성자 프로필 링크는 회원일 때만(관리자 글·탈퇴 회원 글은 링크 없음).
  const profileId = feed.author?.role === "member" ? feed.authorId : null;
  if (view === "not-found") notFound();

  // 임시저장: 본인만 미리보기(공유·댓글·조회수 없이 본문만).
  if (view === "draft-preview") {
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
        <p
          role="status"
          className="mb-6 rounded bg-amber-100 px-3 py-2 text-sm text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
        >
          임시저장 미리보기입니다. 게시 전에는 본인만 볼 수 있어요.
        </p>
        <FeedArticle
          feed={feed}
          authorName={feed.author?.nickname}
          authorId={profileId}
          linkAuthors={role !== "anon"}
          tags={feed.feedTags.map((ft) => ft.tag)}
        />
        <div className="mt-6">
          <Link
            href={`/account/posts/${feed.id}/edit`}
            className="text-sm underline"
          >
            수정하기
          </Link>
        </div>
      </main>
    );
  }

  if (view === "members-only") {
    // 회원 공개 + 비로그인: 안내 + 가입/로그인 유도 + 다른 전체공개 글.
    const { items } = await searchFeeds({ role: "anon", take: 5 });
    return (
      <MemberGate
        title="회원에게만 공개된 글입니다"
        related={items.map((f) => ({
          href: `/feed/${f.slug}`,
          label: f.title,
        }))}
        backHref="/feed"
        backLabel="피드 목록"
      />
    );
  }

  const sp = await searchParams;
  const sort = sp.sort === "newest" ? "newest" : "popular";
  const tagSlugs = feed.feedTags.map((ft) => ft.tag.slug);
  const firstImage = firstContentImage(feed.content);
  const shareImage = firstImage ? toAbsolute(firstImage) : undefined;
  // 본문 주변 데이터는 서로 독립 — 한 번에 병렬 조회.
  const [adminNickname, blocked, adjacent, seriesCtx, related] =
    await Promise.all([
      // 작성자 표시: 회원 글이면 작성자 닉네임, 관리자 글이면 관리자 닉네임.
      feed.author ? null : getAdminNickname(),
      isBlockedMember(), // 차단 회원은 공유 버튼 비노출
      getAdjacentFeeds(feed, role),
      getSeriesContext(feed, role),
      // 회원 뷰어는 숨긴 회원의 글을 관련 글에서도 뺀다
      session?.role === "member"
        ? getMutedIds(session.userId).then((muted) =>
            getRelatedFeeds(feed.id, tagSlugs, role, 5, muted),
          )
        : getRelatedFeeds(feed.id, tagSlugs, role, 5),
    ]);
  const authorName = feed.author?.nickname ?? adminNickname ?? "";
  const { prev, next } = adjacent;
  // 신고: 회원이 본인 아닌 회원 글에만(관리자 글·본인 글 제외).
  // 작성자 본인: 게시 글에서도 바로 수정·삭제(이전엔 '내 글' 탭에서만 가능).
  const isAuthor =
    session?.role === "member" &&
    !!feed.authorId &&
    session.userId === feed.authorId;
  const canReportFeed =
    session?.role === "member" &&
    !!feed.authorId &&
    session.userId !== feed.authorId;

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
      {/* 전체공개 글만 구조화 데이터(BlogPosting + Breadcrumb) — 공개 인덱싱 대상. */}
      {feed.visibility === "public" && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: jsonLdHtml(buildFeedJsonLd(feed, authorName)),
          }}
        />
      )}
      <ReadingProgressBar />
      <BackToTopButton />
      <ViewTracker type="feed" id={feed.id} />
      <ReadTracker feedId={feed.id} />
      <FeedArticle
        feed={feed}
        authorName={authorName}
        authorId={profileId}
        linkAuthors={role !== "anon"}
        tags={feed.feedTags.map((ft) => ft.tag)}
        printUrl={absoluteUrl(`/feed/${feed.slug}`)}
      />
      {/* 글 아래 화면 전용 영역(공유·작성자 메뉴·신고·이전/다음·시리즈·댓글·관련 글) — 인쇄에선 본문만 남긴다. */}
      <div className="print:hidden">
        {/* 비공개(초안)는 공유해도 타인에겐 404, 차단 회원은 공유 불가 — 공유 버튼 비노출. */}
        {feed.visibility !== "private" && !blocked && (
          <div className="mt-6 border-t border-black/[.06] pt-6 dark:border-white/[.1]">
            <ShareBar
              url={absoluteUrl(`/feed/${feed.slug}`)}
              title={feed.title}
              description={feed.summary?.trim() || undefined}
              kakaoKey={process.env.KAKAO_JS_KEY}
              imageUrl={shareImage}
            />
          </div>
        )}
        {isAuthor && (
          <div className="mt-4 flex justify-end gap-3 text-sm">
            <Link
              href={`/account/posts/${feed.id}/edit`}
              className="text-zinc-600 hover:underline dark:text-zinc-300"
            >
              수정
            </Link>
            <UnpublishPostButton id={feed.id} title={feed.title} />
            <DeletePostButton
              id={feed.id}
              title={feed.title}
              kind="post"
              redirectTo="/account/posts"
            />
          </div>
        )}
        {role === "admin" && !feed.authorId && (
          <AdminPostTools id={feed.id} title={feed.title} />
        )}
        {canReportFeed && (
          <div className="mt-4 text-right text-xs text-zinc-500">
            <ReportButton targetType="feed" targetId={feed.id} />
          </div>
        )}
        {/* 관리자: 회원 글 바로 숨김/해제(관리자 글은 비공개 전환으로 관리) */}
        {role === "admin" && feed.authorId && (
          <div className="mt-4 flex items-center justify-end gap-2 text-xs text-zinc-500">
            {feed.hiddenAt && <span>신고 등으로 가려진 글입니다.</span>}
            <AdminModerationButton
              targetId={feed.id}
              hidden={!!feed.hiddenAt}
            />
          </div>
        )}
        <PrevNextNav prev={prev} next={next} />
        {seriesCtx && <SeriesNav ctx={seriesCtx} />}
        <FeedEngagement
          feedId={feed.id}
          slug={feed.slug}
          sort={sort}
          highlightCommentId={sp.c}
          authorId={feed.authorId}
        />
        <RelatedFeeds items={related} />
      </div>
    </main>
  );
}
