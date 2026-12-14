import Link from "next/link";

// 헤더 검색 진입(아이콘만 있어 이름을 붙인다). 사이트 전체 검색 /search로.
export default function SearchLink() {
  return (
    <Link
      href="/search"
      aria-label="검색"
      className="rounded-full p-1.5 text-zinc-600 hover:bg-black/[.05] hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[.08] dark:hover:text-zinc-50"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
    </Link>
  );
}
