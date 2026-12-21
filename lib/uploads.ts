import "server-only";
import { prisma } from "@/lib/prisma";
import {
  prepareImage,
  writeImage,
  deleteUpload,
  uploadNameFromUrl,
  type UploadResult,
} from "@/lib/save-image";
import { isReferenced } from "@/lib/upload-cleanup";

// 업로드 소유 기록. URL 형식만으론 누가 올렸는지 알 수 없어, 남의 업로드(다른 회원 아바타·
// 관리자 본문 이미지)를 아바타로 지정한 뒤 교체하면 그 파일이 지워졌다. 아바타 지정과 교체 시
// 삭제를 본인 기록과 일치할 때만 허용한다. ownerId null = 관리자 업로드.
export type UploadKind = "avatar" | "post" | "admin";

const MB = 1024 * 1024;
// 회원별 업로드 용량 상한(관리자 제외). 요청 한도(10분 30장)만으론 하루 수십 GB까지 올릴 수 있어
// 디스크를 채울 수 있었다. 저장 크기(메타데이터 제거 후)를 기록해 합산한다.
// 크기 기록 도입 전 업로드는 0으로 계산된다(백필 없음 — 한도를 넉넉히 잡은 이유).
export const UPLOAD_QUOTA = { dailyBytes: 50 * MB, totalBytes: 1024 * MB };

// 이번 파일까지 더해 한도를 넘으면 안내 문구, 아니면 null. 동시 업로드가 같은 합계를 읽으면 조금 넘을 수 있으나
// 요청 한도가 동시 건수를 묶어 초과분은 몇 장 수준.
async function quotaError(
  ownerId: string,
  size: number,
): Promise<string | null> {
  const since = new Date(Date.now() - 24 * 3600_000);
  const [day, all] = await Promise.all([
    prisma.upload.aggregate({
      where: { ownerId, createdAt: { gte: since } },
      _sum: { size: true },
    }),
    prisma.upload.aggregate({ where: { ownerId }, _sum: { size: true } }),
  ]);
  if ((all._sum.size ?? 0) + size > UPLOAD_QUOTA.totalBytes)
    return `회원당 전체 업로드 용량(${UPLOAD_QUOTA.totalBytes / MB}MB)을 다 썼어요. 관리자에게 문의해 주세요.`;
  if ((day._sum.size ?? 0) + size > UPLOAD_QUOTA.dailyBytes)
    return `24시간 동안 올릴 수 있는 용량(${UPLOAD_QUOTA.dailyBytes / MB}MB)을 넘었어요. 나중에 다시 시도해 주세요.`;
  return null;
}

// 검증·정리 → (회원이면) 용량 확인 → 저장 + 소유·크기 기록. 기록에 실패하면 방금 쓴 파일도 지워 고아 파일을 남기지 않는다.
export async function saveOwnedImage(
  file: unknown,
  ownerId: string | null,
  kind: UploadKind,
): Promise<UploadResult> {
  const img = await prepareImage(file);
  if ("error" in img) return img;
  const size = img.buf.length;
  if (ownerId) {
    const error = await quotaError(ownerId, size);
    if (error) return { error };
  }
  const res = await writeImage(img);
  const name = uploadNameFromUrl(res.url)!;
  try {
    await prisma.upload.create({ data: { name, ownerId, kind, size } });
  } catch (e) {
    await deleteUpload(res.url);
    throw e;
  }
  return res;
}

export async function isOwnedUpload(
  url: string,
  ownerId: string | null,
  kind: UploadKind,
): Promise<boolean> {
  const name = uploadNameFromUrl(url);
  if (!name) return false;
  const row = await prisma.upload.findUnique({
    where: { name },
    select: { ownerId: true, kind: true },
  });
  return !!row && row.ownerId === ownerId && row.kind === kind;
}

// 아바타로 지정 가능한지: 본인이 아바타로 올린 파일, 또는 이미 지정돼 있던 현재 아바타
// (소유 기록 도입 전 파일 — 백필하지 않으므로 기록이 없다). 본문 이미지는 아바타 교체 시
// 지워지면 글이 깨지므로 허용하지 않는다.
export async function canUseAsAvatar(
  userId: string,
  url: string,
): Promise<boolean> {
  const name = uploadNameFromUrl(url);
  if (!name) return false;
  if (await isOwnedUpload(url, userId, "avatar")) return true;
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { avatarUrl: true },
  });
  return !!u?.avatarUrl && uploadNameFromUrl(u.avatarUrl) === name;
}

// 본인 기록과 일치할 때만 기록·파일을 지운다. 기록 없는(소유 불명) 파일은 건드리지 않음 —
// 고아 파일 정리는 별도 작업으로.
export async function deleteOwnedUpload(
  url: string,
  ownerId: string | null,
  kind: UploadKind,
): Promise<boolean> {
  const name = uploadNameFromUrl(url);
  if (!name) return false;
  // 아직 어딘가(글 본문·수정 이력·댓글 등)가 쓰는 파일은 지우지 않는다 — 예전에 아바타 파일을 글에 넣어 두었으면
  // 아바타를 바꿀 때 글 속 그림이 깨졌다. 기록·파일은 그대로 두고, 나중에 아무도 안 쓰면 고아 정리가 지운다.
  if (await isReferenced(name)) return false;
  const { count } = await prisma.upload.deleteMany({
    where: { name, ownerId, kind },
  });
  if (count === 0) return false;
  await deleteUpload(url);
  return true;
}
