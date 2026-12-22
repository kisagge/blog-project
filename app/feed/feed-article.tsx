import Link from "next/link";
import { readingTimeMinutes, extractToc } from "@/lib/content";
import { postedAt, visibleEditedAt } from "@/lib/feed-dates";
import Toc from "@/app/feed/toc";
import MarkdownContent from "@/app/markdown-content";
import KstTime from "@/app/ui/kst-time";
import AuthorName from "@/app/ui/author-name";

// 공개 상세와 미리보기가 공유하는 글 렌더(제목·게시일·마크다운 본문).
export default function FeedArticle({
  feed,
  authorName,
  authorId,
  linkAuthors = true,
  tags = [],
  printUrl,
}: {
  feed: {
    title: string;
    createdAt: Date;
    publishedAt?: Date | null; // 게시 시각(예약 발행 글은 작성일보다 늦음) — 표시는 이 날짜
    editedAt?: Date | null; // 게시 후 본문 수정 시각(날짜가 바뀐 수정만 표시)
    content: string;
    viewCount?: number;
    hiddenAt?: Date | null; // 신고로 가린 글(관리자만 봄) — 이미지는 관리자 전용 주소로(lib/hidden-uploads)
  };
  authorName?: string;
  authorId?: string | null; // 회원 글이면 작성자 id(프로필 링크). 관리자 글은 null/undefined.
  linkAuthors?: boolean; // 비회원(anon) 뷰어에겐 false → 닉네임 평문(막다른 프로필 링크 제거).
  tags?: { name: string; slug: string }[];
  printUrl?: string; // 인쇄·PDF에서만 보이는 원문 주소(종이에서 원문을 다시 찾게)
}) {
  const minutes = readingTimeMinutes(feed.content);
  const toc = extractToc(feed.content);
  const shown = postedAt(feed);
  const editedAt = visibleEditedAt(feed.editedAt, shown);
  return (
    <article>
      <header className="mb-8 border-b border-black/[.06] pb-6 dark:border-white/[.1]">
        <h1 className="text-3xl font-semibold tracking-tight">{feed.title}</h1>
        <p className="mt-2 text-sm text-zinc-500">
          {authorName && (
            <>
              <AuthorName
                id={authorId}
                name={authorName}
                link={!!linkAuthors}
              />
              {" · "}
            </>
          )}
          <KstTime value={shown} />
          {editedAt && (
            <span>
              {" "}
              · 수정 <KstTime value={editedAt} />
            </span>
          )}
          {typeof feed.viewCount === "number" && (
            <span> · 조회 {feed.viewCount.toLocaleString()}</span>
          )}
          <span> · 약 {minutes}분</span>
        </p>
        {tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {tags.map((t) => (
              <Link
                key={t.slug}
                href={`/feed?tag=${encodeURIComponent(t.slug)}`}
                className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-700 hover:bg-amber-200 dark:bg-amber-900/40 dark:text-amber-300 dark:hover:bg-amber-900/60"
              >
                #{t.name}
              </Link>
            ))}
          </div>
        )}
      </header>
      <Toc items={toc} />
      {/* 회원 글은 다른 사이트 이미지를 불러오지 않는다(독자 IP 보호 — lib/member-images) */}
      <MarkdownContent
        content={feed.content}
        externalImages={authorId ? "link" : "allow"}
        uploads={authorId && feed.hiddenAt ? "hidden" : "public"}
      />
      {printUrl && (
        <p className="mt-10 hidden text-xs text-zinc-500 print:block">
          원문: {printUrl}
        </p>
      )}
    </article>
  );
}
