"use server";
import { revalidatePath } from "next/cache";
import { LOGIN_REQUIRED } from "@/lib/form-state";
import { getMemberSession } from "@/lib/dal";
import { blockUser, unblockUser } from "@/lib/blocks";
import { allowAction, TOO_MANY_REQUESTS } from "@/lib/rate-limit";
import { guardPublicAccess } from "@/lib/site-config";

// 공개 액션은 모두 맨 앞에서 점검 모드 가드(누락은 app/maintenance-guard.test가 잡는다).

type BlockActionResult = { blocked: boolean } | { error: string };

async function blockGuard(): Promise<{ userId: string } | { error: string }> {
  const session = await getMemberSession();
  if (!session) return { error: LOGIN_REQUIRED };
  if (!allowAction("block", session.userId))
    return { error: TOO_MANY_REQUESTS };
  return { userId: session.userId };
}

// 대상 프로필(버튼·팔로우 수)·회원 글 목록·내 숨김·차단 목록. 글·댓글은 다시 열 때 반영.
function revalidateBlock(targetId: string) {
  revalidatePath(`/u/${targetId}`);
  revalidatePath("/community");
  revalidatePath("/account/muted");
}

export async function blockAction(
  targetId: string,
): Promise<BlockActionResult> {
  await guardPublicAccess();
  const g = await blockGuard();
  if ("error" in g) return g;
  const res = await blockUser(g.userId, targetId);
  if (!res.ok) return { error: res.error };
  revalidateBlock(targetId);
  return { blocked: true };
}

export async function unblockAction(
  targetId: string,
): Promise<BlockActionResult> {
  await guardPublicAccess();
  const g = await blockGuard();
  if ("error" in g) return g;
  await unblockUser(g.userId, targetId);
  revalidateBlock(targetId);
  return { blocked: false };
}
