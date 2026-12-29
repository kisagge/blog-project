import { verifySession } from "@/lib/dal";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  getMemberDetail,
  listMemberComments,
  listMemberPostsForAdmin,
} from "@/lib/admin-members";
import { commentPermalink } from "@/lib/share";
import {
  BlockUserButton,
  WithdrawMemberButton,
} from "@/app/admin/block-user-button";
import AdminModerationButton from "@/app/feed/admin-moderation-button";
import KstTime from "@/app/ui/kst-time";
import Pager, { parsePage } from "@/app/ui/pager";
import ResetProfileButton from "@/app/admin/reset-profile-button";

export const metadata = { title: "회원 상세 · 관리자" };

const STATUS_LABEL: Record<string, string> = {
  approved: "승인",
  blocked: "차단됨",
  pending: "승인 대기",
  rejected: "거절됨",
  withdrawn: "탈퇴",
};

// 목록에서 버튼·링크를 구별할 짧은 이름(댓글 앞부분).
const excerpt = (s: string, n = 40) => (s.length > n ? `${s.slice(0, n)}…` : s);

function Badge({ children, tone }: { children: string; tone: "red" | "zinc" }) {
  return (
    <span
      className={
        tone === "red"
          ? "shrink-0 rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-700 dark:bg-red-900/40 dark:text-red-300"
          : "shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
      }
    >
      {children}
    </span>
  );
}

export default async function AdminMemberDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; page?: string }>;
}) {
  await verifySession(); // 레이아웃 가드는 페이지 렌더를 막지 못한다 — 데이터 조회 전에 직접(admin-guard.test)
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const member = await getMemberDetail(id);
  if (!member) notFound();
  const tab = sp.tab === "comments" ? "comments" : "posts";
  const page = parsePage(sp.page);
  const label = `${member.nickname} · ${member.email}`;
  const s = member.stats;
  const base = `/admin/members/${member.id}`;

  return (
    <section>
      <Link
        href="/admin/members"
        className="text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
      >
        ← 회원 관리
      </Link>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            <span className="truncate">{member.nickname}</span>
            <Badge tone={member.status === "approved" ? "zinc" : "red"}>
              {STATUS_LABEL[member.status] ?? member.status}
            </Badge>
          </h1>
          <p className="mt-1 truncate text-sm text-zinc-500">{member.email}</p>
          {member.bio && (
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
              {member.bio}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 text-sm">
          {member.status === "approved" && (
            <Link
              href={`/u/${member.id}`}
              className="rounded border border-black/15 px-2 py-1 dark:border-white/20"
            >
              공개 프로필
            </Link>
          )}
          {member.status === "approved" && (
            <ResetProfileButton id={member.id} label={label} />
          )}
          {member.status === "blocked" && (
            <WithdrawMemberButton id={member.id} label={label} />
          )}
          {(member.status === "approved" || member.status === "blocked") && (
            <BlockUserButton
              id={member.id}
              blocked={member.status === "blocked"}
              label={label}
            />
          )}
        </div>
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-2 rounded-lg border border-black/[.08] p-4 text-sm sm:grid-cols-4 dark:border-white/[.145]">
        {[
          ["가입", <KstTime key="j" value={member.createdAt} />],
          ["글", `${s.posts}개 (임시저장 ${s.drafts})`],
          ["댓글", `${s.comments}개`],
          ["숨김", `글 ${s.hiddenPosts} · 댓글 ${s.hiddenComments}`],
          ["받은 신고", `${s.reportsReceived}건`],
          ["팔로워", `${s.followers}명`],
          ["팔로잉", `${s.following}명`],
          ...(member.withdrawnAt
            ? [["탈퇴", <KstTime key="w" value={member.withdrawnAt} />]]
            : []),
        ].map(([k, v]) => (
          <div key={String(k)} className="flex flex-col">
            <dt className="text-zinc-500">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>

      <nav
        aria-label="회원 활동"
        className="mt-8 flex gap-4 border-b border-black/[.08] text-sm dark:border-white/[.145]"
      >
        {(
          [
            ["posts", `글 ${s.posts + s.drafts}`],
            ["comments", `댓글 ${s.comments}`],
          ] as const
        ).map(([key, text]) => (
          <Link
            key={key}
            href={`${base}?tab=${key}`}
            aria-current={tab === key ? "page" : undefined}
            className={`-mb-px border-b-2 px-1 pb-2 ${
              tab === key
                ? "border-current font-medium"
                : "border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
            }`}
          >
            {text}
          </Link>
        ))}
      </nav>

      {tab === "posts" ? (
        <PostList memberId={member.id} page={page} base={base} />
      ) : (
        <CommentList memberId={member.id} page={page} base={base} />
      )}
    </section>
  );
}

async function PostList({
  memberId,
  page,
  base,
}: {
  memberId: string;
  page: number;
  base: string;
}) {
  const { items, total, pageSize } = await listMemberPostsForAdmin(
    memberId,
    page,
  );
  if (items.length === 0)
    return <p className="mt-4 text-sm text-zinc-500">작성한 글이 없습니다.</p>;
  return (
    <>
      <h2 className="sr-only">작성한 글</h2>
      <ul className="mt-2 flex flex-col divide-y divide-black/[.06] dark:divide-white/[.1]">
        {items.map((f) => (
          <li
            key={f.id}
            className="flex items-center justify-between gap-3 py-3 text-sm"
          >
            <div className="min-w-0">
              <p className="flex items-center gap-2">
                {f.status === "published" ? (
                  <Link
                    href={`/feed/${f.slug}`}
                    className="truncate font-medium hover:underline"
                  >
                    {f.title}
                  </Link>
                ) : (
                  <span className="truncate font-medium">{f.title}</span>
                )}
                {f.status === "draft" && <Badge tone="zinc">임시저장</Badge>}
                {f.hiddenAt && <Badge tone="red">숨김</Badge>}
              </p>
              <p className="mt-0.5 text-xs text-zinc-500">
                <KstTime value={f.publishedAt ?? f.createdAt} /> · 댓글{" "}
                {f._count.comments}
              </p>
            </div>
            {f.status === "published" && (
              <AdminModerationButton
                targetId={f.id}
                hidden={!!f.hiddenAt}
                label={f.title}
              />
            )}
          </li>
        ))}
      </ul>
      <Pager
        page={page}
        total={total}
        pageSize={pageSize}
        basePath={base}
        query="tab=posts"
      />
    </>
  );
}

async function CommentList({
  memberId,
  page,
  base,
}: {
  memberId: string;
  page: number;
  base: string;
}) {
  const { items, total, pageSize } = await listMemberComments(memberId, page);
  if (items.length === 0)
    return (
      <p className="mt-4 text-sm text-zinc-500">작성한 댓글이 없습니다.</p>
    );
  return (
    <>
      <h2 className="sr-only">작성한 댓글</h2>
      <ul className="mt-2 flex flex-col divide-y divide-black/[.06] dark:divide-white/[.1]">
        {items.map((c) => (
          <li
            key={c.id}
            className="flex items-start justify-between gap-3 py-3 text-sm"
          >
            <div className="min-w-0">
              <p className="break-words whitespace-pre-wrap">
                {c.deletedAt ? (
                  <span className="text-zinc-500">
                    (작성자가 삭제한 댓글) {excerpt(c.content, 120)}
                  </span>
                ) : (
                  excerpt(c.content, 200)
                )}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                <KstTime value={c.createdAt} withTime />
                <span aria-hidden="true">·</span>
                <Link
                  href={commentPermalink(c.feed.slug, c.id)}
                  className="hover:underline"
                >
                  {c.feed.title}
                </Link>
                {c.hiddenAt && <Badge tone="red">숨김</Badge>}
                {c.deletedAt && <Badge tone="zinc">삭제됨</Badge>}
              </p>
            </div>
            {!c.deletedAt && (
              <AdminModerationButton
                targetType="comment"
                targetId={c.id}
                hidden={!!c.hiddenAt}
                label={excerpt(c.content)}
              />
            )}
          </li>
        ))}
      </ul>
      <Pager
        page={page}
        total={total}
        pageSize={pageSize}
        basePath={base}
        query="tab=comments"
      />
    </>
  );
}
