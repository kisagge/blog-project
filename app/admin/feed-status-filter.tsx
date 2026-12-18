import Link from "next/link";
import type { AdminFeedStatus } from "@/lib/feeds";

const FILTERS: { value?: AdminFeedStatus; label: string }[] = [
  { label: "전체" },
  { value: "draft", label: "초안" },
  { value: "scheduled", label: "예약" },
  { value: "public", label: "전체 공개" },
  { value: "members", label: "회원 공개" },
  { value: "private", label: "비공개" },
];

// 관리자 글 목록 상태 필터(?status=). 검색어는 유지하고 페이지는 처음으로.
export default function FeedStatusFilter({
  current,
  q,
}: {
  current?: AdminFeedStatus;
  q: string;
}) {
  const href = (value?: AdminFeedStatus) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (value) params.set("status", value);
    const qs = params.toString();
    return qs ? `/admin/feeds?${qs}` : "/admin/feeds";
  };
  return (
    <nav aria-label="글 상태" className="mb-6 flex flex-wrap gap-1.5">
      {FILTERS.map((f) => {
        const active = f.value === current;
        return (
          <Link
            key={f.label}
            href={href(f.value)}
            aria-current={active ? "page" : undefined}
            className={`rounded-full px-3 py-1 text-sm ${
              active
                ? "bg-foreground text-background"
                : "border border-black/15 hover:bg-black/[.03] dark:border-white/20 dark:hover:bg-white/[.05]"
            }`}
          >
            {f.label}
          </Link>
        );
      })}
    </nav>
  );
}
