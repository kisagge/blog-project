"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getMemberSession } from "@/lib/dal";
import { MemberPostSchema, fieldErrors } from "@/lib/validation";
import {
  saveDraft,
  publishPost,
  deleteMyPost,
  unpublishPost,
} from "@/lib/member-posts";
import { LOGIN_REQUIRED, type FormState } from "@/lib/form-state";
import { allowAction, TOO_MANY_REQUESTS } from "@/lib/rate-limit";
import { guardPublicAccess } from "@/lib/site-config";
import { clearPublicCaches } from "@/lib/public-cache";

export type PostFormState = FormState;

// 게시 글이 바뀌면: 내 계정(프로필 글 목록) + 피드 목록·상세.
function revalidatePublished() {
  revalidatePath("/account");
  revalidatePath("/feed", "layout");
  clearPublicCaches(); // 인기 글·태그 글 수(메모리 캐시) — 지운·내린 글이 1분 동안 남지 않게
}

// 작성기 제출: 버튼의 intent(draft|publish)로 분기. id 있으면 기존 글 수정.
export async function submitPost(
  _state: PostFormState,
  formData: FormData,
): Promise<PostFormState> {
  await guardPublicAccess(); // 점검 중엔 게시·삭제도 막는다(팔로워 새 글 알림이 막힌 화면으로 가지 않게)
  const session = await getMemberSession();
  if (!session) return { error: LOGIN_REQUIRED };
  if (!allowAction("postWrite", session.userId))
    return { error: TOO_MANY_REQUESTS };

  const intent = String(formData.get("intent") ?? "");
  const idValue = String(formData.get("id") ?? "");
  const id = idValue ? idValue : undefined;
  const parsed = MemberPostSchema.safeParse({
    title: String(formData.get("title") ?? ""),
    content: String(formData.get("content") ?? ""),
    tags: String(formData.get("tags") ?? ""),
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  if (intent === "draft") {
    const r = await saveDraft(session.userId, { id, ...parsed.data });
    if (!r.ok) return { error: r.error };
    revalidatePath("/account/posts");
    redirect("/account/posts"); // 임시저장 목록이 있는 '내 글' 탭(프로필 탭 /account가 아니라)
  }
  if (intent === "publish") {
    const r = await publishPost(session.userId, { id, ...parsed.data });
    if (!r.ok) return { error: r.error };
    revalidatePublished();
    redirect(`/feed/${r.value.slug}`);
  }
  return { error: "알 수 없는 요청입니다." };
}

export async function deleteMyPostAction(formData: FormData) {
  await guardPublicAccess(); // 점검 중엔 게시·삭제도 막는다(팔로워 새 글 알림이 막힌 화면으로 가지 않게)
  const session = await getMemberSession();
  if (!session || !allowAction("postWrite", session.userId)) return;
  await deleteMyPost(session.userId, String(formData.get("id") ?? ""));
  revalidatePublished();
}

// 게시 취소(임시저장으로). 실패하면 이유를 돌려줘 버튼이 안내한다(임시저장 가득·가려진 글 등).
export async function unpublishPostAction(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  await guardPublicAccess(); // 점검 중엔 게시·삭제도 막는다(팔로워 새 글 알림이 막힌 화면으로 가지 않게)
  const session = await getMemberSession();
  if (!session) return { ok: false, error: LOGIN_REQUIRED };
  if (!allowAction("postWrite", session.userId))
    return { ok: false, error: TOO_MANY_REQUESTS };
  const r = await unpublishPost(session.userId, String(id));
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePublished();
  revalidatePath("/account/posts");
  return { ok: true };
}
