"use server";
import { revalidatePath } from "next/cache";
import { getMemberSession } from "@/lib/dal";
import { ProfileSchema, fieldErrors } from "@/lib/validation";
import {
  updateProfile,
  isNicknameTaken,
  NICKNAME_TAKEN_MESSAGE,
  NicknameTakenError,
  bumpMemberSessionVersion,
} from "@/lib/users";
import { createMemberSession } from "@/lib/session";
import { canUseAsAvatar, deleteOwnedUpload } from "@/lib/uploads";
import { LOGIN_REQUIRED, type FormState } from "@/lib/form-state";
import { allowAction, TOO_MANY_REQUESTS } from "@/lib/rate-limit";

export type AccountState = FormState;

export async function updateProfileAction(
  _state: AccountState,
  formData: FormData,
): Promise<AccountState> {
  const session = await getMemberSession();
  if (!session) return { error: LOGIN_REQUIRED };
  if (!allowAction("profileUpdate", session.userId))
    return { error: TOO_MANY_REQUESTS };

  const parsed = ProfileSchema.safeParse({
    nickname: String(formData.get("nickname") ?? ""),
    bio: String(formData.get("bio") ?? ""),
    avatarUrl: String(formData.get("avatarUrl") ?? ""),
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  if (await isNicknameTaken(parsed.data.nickname, session.userId))
    return { errors: { nickname: [NICKNAME_TAKEN_MESSAGE] } };
  // 남의 업로드를 아바타로 지정 → 교체 시 그 파일이 삭제되는 것을 막기 위해 본인 아바타 업로드만 허용.
  if (
    parsed.data.avatarUrl &&
    !(await canUseAsAvatar(session.userId, parsed.data.avatarUrl))
  )
    return {
      errors: {
        avatarUrl: ["직접 업로드한 이미지만 아바타로 쓸 수 있습니다."],
      },
    };

  let saved: Awaited<ReturnType<typeof updateProfile>>;
  try {
    saved = await updateProfile(session.userId, parsed.data);
  } catch (e) {
    // 검사 뒤 다른 회원이 먼저 같은 닉네임을 가져감(경합)
    if (e instanceof NicknameTakenError)
      return { errors: { nickname: [NICKNAME_TAKEN_MESSAGE] } };
    throw e;
  }
  const { nickname, replacedAvatarUrl } = saved;
  await createMemberSession(session.userId, nickname, session.sv ?? 0); // 세션 닉네임 갱신(버전 유지)
  // 이전 아바타 파일 정리 — 본인 아바타 업로드 기록과 일치할 때만 삭제.
  if (replacedAvatarUrl)
    await deleteOwnedUpload(replacedAvatarUrl, session.userId, "avatar");
  revalidatePath("/", "layout"); // 헤더/드로어 닉네임 반영
  return { done: true, values: { nickname } }; // 정리해 저장한 닉네임으로 칸을 바꾸도록
}

// 다른 모든 기기에서 로그아웃(이 기기는 새 버전으로 다시 발급해 로그인 유지).
export async function logoutOtherMemberSessionsAction(
  _state: FormState,
): Promise<FormState> {
  const session = await getMemberSession();
  if (!session) return { error: LOGIN_REQUIRED };
  const u = await bumpMemberSessionVersion(session.userId);
  await createMemberSession(session.userId, u.nickname, u.sessionVersion);
  return { done: true };
}
