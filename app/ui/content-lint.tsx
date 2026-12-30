"use client";
import { useEffect, useRef, useState } from "react";
import type { LintIssue } from "@/lib/content-lint";
import type { FeedLinkProblem } from "@/lib/feeds";

type Item = { key: string; where: string; message: string };

// 편집기 아래 글 점검 경고 — 입력이 멈추면 점검해 줄별로 안내(저장은 막지 않음). 요약 문구만 화면 읽기
// 안내(status)라 개수가 바뀔 때만 읽힌다. checkLinks(관리자)를 주면 없는 글·게시 전 글로 가는 링크도.
export default function ContentLint({
  value,
  delay = 400,
  checkLinks,
}: {
  value: string;
  delay?: number;
  checkLinks?: (slugs: string[]) => Promise<FeedLinkProblem[]>;
}) {
  const [items, setItems] = useState<Item[] | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    const my = ++seq.current;
    const t = setTimeout(async () => {
      // 빈 본문은 점검할 게 없다 — 새 글 화면에서 파서를 쓰기 전엔 불러오지 않게
      if (!value.trim()) {
        if (my === seq.current) setItems(null);
        return;
      }
      // 마크다운 파서는 입력이 멈춘 뒤에 불러온다 — 편집기 첫 화면 무게에 더하지 않게
      const { internalFeedSlugs, lintMarkdown } =
        await import("@/lib/content-lint");
      const found: Item[] = lintMarkdown(value).map((i: LintIssue) => ({
        key: `${i.kind}-${i.line}`,
        where: `${i.line}번째 줄`,
        message: i.message,
      }));
      const slugs = checkLinks ? internalFeedSlugs(value) : [];
      if (checkLinks && slugs.length) {
        try {
          for (const p of await checkLinks(slugs))
            found.push({
              key: `link-${p.slug}`,
              where: `링크 /feed/${p.slug}`,
              message:
                p.problem === "missing"
                  ? "없는 글로 가는 링크 — 주소(slug)를 확인해 주세요."
                  : "아직 게시되지 않은 글(초안·예약·비공개)로 가는 링크 — 독자는 열 수 없어요.",
            });
        } catch {
          // 링크 점검 실패는 조용히(다음 입력 때 다시)
        }
      }
      if (my === seq.current) setItems(found);
    }, delay);
    return () => clearTimeout(t);
  }, [value, delay, checkLinks]);

  if (items === null) return null;
  return (
    <div className="mt-2 text-sm">
      <p role="status" className="text-zinc-600 dark:text-zinc-300">
        {items.length
          ? `점검: 확인할 곳 ${items.length}개(저장은 그대로 됩니다)`
          : "점검: 확인할 곳 없음"}
      </p>
      {items.length > 0 && (
        <ul className="mt-1 flex flex-col gap-1 text-amber-800 dark:text-amber-300">
          {items.map((i) => (
            <li key={i.key}>
              <span className="font-medium">{i.where}</span>: {i.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
