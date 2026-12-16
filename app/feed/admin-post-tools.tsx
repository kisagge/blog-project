import Link from "next/link";

// 글 상세의 관리자 도구(관리자 글). 예전엔 공개 화면에 관리자 수정 링크가 없어, 읽다가 오타를 보면
// 관리자 → 글 목록 → 검색 → 수정으로 다시 찾아 들어가야 했다. 인쇄에서는 숨긴다.
export default function AdminPostTools({
  id,
  title,
}: {
  id: string;
  title: string;
}) {
  return (
    <nav
      aria-label={`관리자 글 도구: ${title}`}
      className="mt-4 flex justify-end gap-3 text-sm print:hidden"
    >
      <Link
        href={`/admin/${id}/edit`}
        className="text-zinc-600 hover:underline dark:text-zinc-300"
      >
        수정
      </Link>
      <Link
        href={`/admin/${id}/revisions`}
        className="text-zinc-600 hover:underline dark:text-zinc-300"
      >
        수정 이력
      </Link>
    </nav>
  );
}
