"use server";
import { revalidatePath } from "next/cache";
import { verifySession } from "@/lib/dal";
import { logAudit } from "@/lib/audit";
import { clearPublicCaches } from "@/lib/public-cache";
import type { FormState } from "@/lib/form-state";
import {
  deleteTag,
  deleteUnusedTags,
  mergeTag,
  renameTag,
} from "@/lib/admin-tags";

// 관리자 태그 관리 액션: 이름 변경·합치기·삭제·글 없는 태그 정리. 모두 감사 로그 + 공개 화면 갱신.

// 태그는 목록·상세·태그 페이지·커뮤니티·sitemap·RSS에 드러난다.
function revalidateTags() {
  revalidatePath("/feed", "layout");
  revalidatePath("/community");
  revalidatePath("/sitemap.xml");
  revalidatePath("/admin/tags");
  clearPublicCaches(); // RSS·sitemap·태그 글 수
}

export async function renameTagAction(
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  await verifySession();
  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "");
  const res = await renameTag(id, name);
  if (!res.ok) return { errors: { name: [res.error] }, values: { name } };
  await logAudit({
    action: "tag.rename",
    targetType: "tag",
    targetId: id,
    summary: `태그 이름 변경: ${name.trim()}`,
  });
  revalidateTags();
  return { done: true };
}

export async function mergeTagAction(
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  await verifySession();
  const id = String(formData.get("id") ?? "");
  const target = String(formData.get("target") ?? "");
  const res = await mergeTag(id, target);
  if (!res.ok) return { errors: { target: [res.error] }, values: { target } };
  await logAudit({
    action: "tag.merge",
    targetType: "tag",
    targetId: id,
    summary: `태그 합치기: 글 ${res.value.moved}개 → ‘${res.value.into}’`,
  });
  revalidateTags();
  return { done: true };
}

export async function deleteTagAction(id: string) {
  await verifySession();
  const res = await deleteTag(id);
  if (!res.ok) return;
  await logAudit({
    action: "tag.delete",
    targetType: "tag",
    targetId: id,
    summary: `태그 삭제: ${res.value.name}(글 ${res.value.feeds}개에서 제거)`,
  });
  revalidateTags();
}

export type CleanupState = { done?: boolean; deleted?: number } | undefined;

export async function deleteUnusedTagsAction(
  _state: CleanupState,
): Promise<CleanupState> {
  await verifySession();
  const deleted = await deleteUnusedTags();
  await logAudit({
    action: "tag.cleanup",
    targetType: "tag",
    summary: `글 없는 태그 ${deleted}개 삭제`,
  });
  revalidatePath("/admin/tags");
  return { done: true, deleted };
}
