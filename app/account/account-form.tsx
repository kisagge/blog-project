"use client";
import { INPUT_CLASS, PRIMARY_BTN } from "@/lib/ui";
import { useActionState, useRef, useState } from "react";
import { updateProfileAction, type AccountState } from "./actions";
import { uploadAvatar } from "./avatar-action";
import Avatar from "@/app/avatar";
import FormField from "@/app/ui/form-field";
import {
  AVATAR_MAX_EDGE,
  takeFile,
  useImageUpload,
} from "@/app/ui/use-image-upload";

const BIO_MAX = 160;

export default function AccountForm({
  email,
  nickname,
  bio,
  avatarUrl,
}: {
  email: string;
  nickname: string;
  bio: string;
  avatarUrl: string;
}) {
  const [state, action, pending] = useActionState<AccountState, FormData>(
    updateProfileAction,
    undefined,
  );
  const [nick, setNick] = useState(nickname);
  // 저장되면 서버가 정리해 저장한 닉네임(보이지 않는 문자·여러 칸 공백 제거)으로 칸을 맞춘다 — 렌더 중 이전 상태와 비교.
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state?.done && state.values?.nickname) setNick(state.values.nickname);
  }
  const [bioValue, setBioValue] = useState(bio);
  const [avatar, setAvatar] = useState(avatarUrl);
  const { uploading, uploadFile } = useImageUpload(uploadAvatar, {
    maxEdge: AVATAR_MAX_EDGE,
  });
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const dirty =
    (nick.trim() !== nickname.trim() && nick.trim() !== "") ||
    bioValue.trim() !== bio.trim() ||
    avatar !== avatarUrl;

  async function onPickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = takeFile(e);
    if (!file) return;
    setAvatarError(null);
    const res = await uploadFile(file);
    if ("error" in res) return setAvatarError(res.error);
    setAvatar(res.url);
  }

  return (
    <form action={action} className="flex w-full max-w-sm flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-zinc-500">이메일</span>
        <input className={`${INPUT_CLASS} opacity-60`} value={email} disabled />
      </label>

      {/* 아바타 */}
      <div className="flex flex-col gap-2 text-sm">
        <span className="text-zinc-500">프로필 이미지</span>
        <div className="flex items-center gap-4">
          <Avatar src={avatar || null} nickname={nick} size={72} />
          <div className="flex flex-col gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={onPickFile}
              disabled={uploading}
              aria-label="프로필 이미지 업로드"
              aria-describedby={
                avatarError || state?.errors?.avatarUrl
                  ? "avatar-error"
                  : undefined
              }
              className="text-xs file:mr-2 file:rounded-full file:border file:border-black/15 file:bg-transparent file:px-3 file:py-1.5 file:text-sm file:font-medium dark:file:border-white/20"
            />
            {avatar && (
              <button
                type="button"
                onClick={() => setAvatar("")}
                className="self-start text-xs text-red-600 underline dark:text-red-400"
              >
                이미지 제거
              </button>
            )}
          </div>
        </div>
        {uploading && (
          <span role="status" className="text-xs text-zinc-500">
            업로드 중…
          </span>
        )}
        {/* 업로드 실패(클라이언트) 또는 저장 시 서버 검증 실패(남의 업로드 지정 등) */}
        {(avatarError || state?.errors?.avatarUrl) && (
          <span
            id="avatar-error"
            role="alert"
            className="text-xs text-red-600 dark:text-red-400"
          >
            {avatarError || state?.errors?.avatarUrl?.[0]}
          </span>
        )}
        <input type="hidden" name="avatarUrl" value={avatar} />
      </div>

      <FormField
        id="account-nickname"
        label="닉네임"
        error={state?.errors?.nickname}
        labelClassName="text-zinc-500"
        className="text-sm"
      >
        {(control) => (
          <input
            {...control}
            name="nickname"
            value={nick}
            onChange={(e) => setNick(e.target.value)}
            maxLength={20}
            autoComplete="nickname"
            className={INPUT_CLASS}
          />
        )}
      </FormField>

      <FormField
        id="account-bio"
        label={
          <>
            자기소개
            <span className="text-xs">
              {bioValue.length}/{BIO_MAX}
            </span>
          </>
        }
        error={state?.errors?.bio}
        labelClassName="flex items-center justify-between text-zinc-500"
        className="text-sm"
      >
        {(control) => (
          <textarea
            {...control}
            name="bio"
            value={bioValue}
            onChange={(e) => setBioValue(e.target.value)}
            maxLength={BIO_MAX}
            rows={3}
            placeholder="간단한 소개를 적어보세요."
            className={`${INPUT_CLASS} resize-y`}
          />
        )}
      </FormField>

      {state?.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
      {state?.done && (
        <p role="status" className="text-sm text-green-700 dark:text-green-400">
          프로필을 저장했습니다.
        </p>
      )}

      <button
        type="submit"
        disabled={pending || uploading || !dirty}
        className={PRIMARY_BTN}
      >
        {pending ? "저장 중…" : "저장"}
      </button>
    </form>
  );
}
