"use server";
import { revalidatePath } from "next/cache";
import { LOGIN_REQUIRED } from "@/lib/form-state";
import { getMemberSession } from "@/lib/dal";
import { muteUser, unmuteUser } from "@/lib/mutes";
import { allowAction, TOO_MANY_REQUESTS } from "@/lib/rate-limit";
import { guardPublicAccess } from "@/lib/site-config";

// 공개 액션은 모두 맨 앞에서 점검 모드 가드(점검 중 비관리자는 /maintenance로) — 페이지가 막혀도 액션은
// 직접 호출할 수 있어서. 누락은 app/maintenance-guard.test가 잡는다.

type MuteActionResult = { muted: boolean } | { error: string };

// 숨기기/해제 공용 앞단: 회원 확인 + 토글 난타 방지.
async function muteGuard(): Promise<{ userId: string } | { error: string }> {
  const session = await getMemberSession();
  if (!session) return { error: LOGIN_REQUIRED };
  if (!allowAction("mute", session.userId)) return { error: TOO_MANY_REQUESTS };
  return { userId: session.userId };
}

// 대상 프로필(버튼)·회원 글 목록·내 숨긴 회원 목록. 댓글은 글을 다시 열 때 반영.
function revalidateMute(targetId: string) {
  revalidatePath(`/u/${targetId}`);
  revalidatePath("/community");
  revalidatePath("/account/muted");
}

export async function muteAction(targetId: string): Promise<MuteActionResult> {
  await guardPublicAccess();
  const g = await muteGuard();
  if ("error" in g) return g;
  const res = await muteUser(g.userId, targetId);
  if (!res.ok) return { error: res.error };
  revalidateMute(targetId);
  return { muted: true };
}

export async function unmuteAction(
  targetId: string,
): Promise<MuteActionResult> {
  await guardPublicAccess();
  const g = await muteGuard();
  if ("error" in g) return g;
  await unmuteUser(g.userId, targetId);
  revalidateMute(targetId);
  return { muted: false };
}
