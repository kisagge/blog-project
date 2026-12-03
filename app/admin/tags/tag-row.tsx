"use client";
import Link from "next/link";
import { useActionState } from "react";
import type { FormState } from "@/lib/form-state";
import ConfirmDialog from "@/app/confirm-dialog";
import FormField from "@/app/ui/form-field";
import {
  deleteTagAction,
  mergeTagAction,
  renameTagAction,
} from "@/app/admin/tags/actions";

const INPUT =
  "rounded border border-black/15 bg-transparent px-2 py-1 text-sm dark:border-white/20";
const BTN =
  "rounded border border-black/15 px-2 py-1 text-sm disabled:opacity-50 dark:border-white/20";

type Tag = { id: string; name: string; slug: string; count: number };

// 태그 한 줄: 태그 페이지 링크·글 수 + 펼치는 관리(이름 변경·합치기·삭제).
// 합칠 태그 입력은 페이지의 <datalist id="tag-names">로 자동완성.
export default function TagRow({ tag }: { tag: Tag }) {
  const [renameState, rename, renaming] = useActionState<FormState, FormData>(
    renameTagAction,
    undefined,
  );
  const [mergeState, merge, merging] = useActionState<FormState, FormData>(
    mergeTagAction,
    undefined,
  );
  const fid = `tag-${tag.id}`;
  return (
    <li className="py-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <Link
          href={`/feed/tags/${encodeURIComponent(tag.slug)}`}
          className="truncate font-medium hover:underline"
        >
          {tag.name}
        </Link>
        <span className="shrink-0 text-zinc-500">글 {tag.count}</span>
      </div>
      <details className="mt-1">
        <summary className="w-fit cursor-pointer text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">
          ‘{tag.name}’ 관리
        </summary>
        <div className="mt-2 flex flex-col gap-3 rounded-lg border border-black/[.08] p-3 dark:border-white/[.145]">
          <form action={rename} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={tag.id} />
            <FormField
              id={`${fid}-name`}
              label="새 이름"
              labelClassName="text-xs font-medium"
              error={renameState?.errors?.name}
            >
              {(control) => (
                <input
                  {...control}
                  name="name"
                  required
                  maxLength={20}
                  defaultValue={renameState?.values?.name ?? tag.name}
                  className={INPUT}
                />
              )}
            </FormField>
            <button type="submit" disabled={renaming} className={BTN}>
              {renaming ? "바꾸는 중…" : "이름 변경"}
            </button>
          </form>
          <form action={merge} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={tag.id} />
            <FormField
              id={`${fid}-target`}
              label="합칠 태그"
              labelClassName="text-xs font-medium"
              hint="이 태그의 글을 고른 태그로 옮기고 이 태그는 지웁니다."
              error={mergeState?.errors?.target}
            >
              {(control) => (
                <input
                  {...control}
                  name="target"
                  list="tag-names"
                  required
                  defaultValue={mergeState?.values?.target}
                  className={INPUT}
                />
              )}
            </FormField>
            <button type="submit" disabled={merging} className={BTN}>
              {merging ? "합치는 중…" : "합치기"}
            </button>
          </form>
          <div>
            <ConfirmDialog
              triggerLabel="삭제"
              triggerAriaLabel={`‘${tag.name}’ 태그 삭제`}
              triggerClassName="rounded border border-red-300 px-2 py-1 text-sm text-red-600 disabled:opacity-50 dark:text-red-400"
              title={`‘${tag.name}’ 태그를 삭제할까요?`}
              desc={`글 ${tag.count}개에서 이 태그가 떼어집니다. 글은 그대로 남습니다.`}
              confirmLabel="삭제"
              confirmClassName="bg-red-600"
              onConfirm={() => deleteTagAction(tag.id)}
            />
          </div>
        </div>
      </details>
    </li>
  );
}
