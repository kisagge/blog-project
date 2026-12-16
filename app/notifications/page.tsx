import Link from "next/link";
import { redirect } from "next/navigation";
import {
  countUnread,
  listNotificationsPage,
  notificationRecipientId,
} from "@/lib/notifications";
import { getSession } from "@/lib/dal";
import { markNotificationsReadAction } from "@/app/actions/notifications";
import Pager, { parsePage } from "@/app/ui/pager";
import KstTime from "@/app/ui/kst-time";
import { signinHref } from "@/lib/next-path";
import NotificationLink from "./notification-link";

export const metadata = { title: "알림" };

const TAB =
  "rounded-full px-3 py-1 text-sm hover:bg-black/[.04] dark:hover:bg-white/[.06]";
const TAB_ON = "bg-foreground text-background hover:bg-foreground";

// 알림 센터. 예전엔 들어오는 순간 전부 읽음이 돼 무엇이 새 알림이었는지·나중에 볼 것을 구분할 수 없었다 →
// 누른 알림만 읽음(NotificationLink), "모두 읽음" 버튼, 전체/안읽음 보기(?filter=unread).
export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; filter?: string }>;
}) {
  const recipientId = await notificationRecipientId();
  if (!recipientId) redirect(signinHref("/notifications"));
  const sp = await searchParams;
  const unreadOnly = sp.filter === "unread";
  const page = parsePage(sp.page);
  const [{ items, total, pageSize }, unread, session] = await Promise.all([
    unreadOnly
      ? listNotificationsPage(recipientId, page, { unreadOnly: true })
      : listNotificationsPage(recipientId, page),
    countUnread(recipientId),
    getSession(),
  ]);
  const base = unreadOnly ? "/notifications?filter=unread" : "/notifications";
  // 범위를 넘은 페이지(알림이 정리되거나 읽어서 줄어든 경우 등)는 첫 페이지로.
  if (items.length === 0 && page > 1) redirect(base);

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-10">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">알림</h1>
        {session?.role === "member" && (
          <Link
            href="/account/notifications"
            className="text-sm text-zinc-500 hover:text-zinc-900 hover:underline dark:hover:text-zinc-100"
          >
            알림 설정
          </Link>
        )}
      </div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="알림 보기" className="flex gap-1">
          <Link
            href="/notifications"
            aria-current={unreadOnly ? undefined : "page"}
            className={`${TAB} ${unreadOnly ? "" : TAB_ON}`}
          >
            전체
          </Link>
          <Link
            href="/notifications?filter=unread"
            aria-current={unreadOnly ? "page" : undefined}
            className={`${TAB} ${unreadOnly ? TAB_ON : ""}`}
          >
            안읽음 {unread}
          </Link>
        </nav>
        {unread > 0 && (
          <form action={markNotificationsReadAction}>
            <button
              type="submit"
              className="rounded-full border border-black/15 px-3 py-1 text-sm hover:bg-black/[.03] dark:border-white/20 dark:hover:bg-white/[.05]"
            >
              모두 읽음
            </button>
          </form>
        )}
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-zinc-500">
          {unreadOnly ? "안읽은 알림이 없습니다." : "알림이 없습니다."}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-black/[.06] dark:divide-white/[.1]">
          {items.map((n) => (
            <li key={n.id} className="py-3">
              <Item
                id={n.id}
                body={n.body}
                url={n.url}
                createdAt={n.createdAt.toISOString()}
                unread={n.readAt === null}
              />
            </li>
          ))}
        </ul>
      )}
      <Pager
        page={page}
        total={total}
        pageSize={pageSize}
        basePath="/notifications"
        query={unreadOnly ? "filter=unread" : ""}
        label="알림 페이지"
      />
    </main>
  );
}

function Item({
  id,
  body,
  url,
  createdAt,
  unread,
}: {
  id: string;
  body: string;
  url: string | null;
  createdAt: string;
  unread: boolean;
}) {
  const content = (
    <span className="flex flex-col gap-0.5">
      <span className={`text-sm ${unread ? "font-medium" : ""}`}>
        {unread && (
          <>
            {/* 점은 장식, 상태는 화면 낭독기용 텍스트로(일반 span에는 aria-label을 쓸 수 없음). */}
            <span
              aria-hidden
              className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-amber-500 align-middle"
            />
            <span className="sr-only">안읽음: </span>
          </>
        )}
        {body}
      </span>
      <KstTime value={createdAt} withTime className="text-xs text-zinc-500" />
    </span>
  );
  return url ? (
    <NotificationLink id={id} href={url} unread={unread}>
      {content}
    </NotificationLink>
  ) : (
    content
  );
}
