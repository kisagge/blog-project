import "server-only";
import { randomUUID } from "crypto";
import { mkdir, writeFile, unlink } from "fs/promises";
import { join } from "path";
import { checkImage, UPLOAD_URL_RE } from "@/lib/upload";
import { imageDimensions } from "@/lib/image-size";
import { stripMetadata } from "@/lib/strip-metadata";

const UPLOAD_DIR = process.env.UPLOAD_DIR ?? "data/uploads";

// 업로드 파일의 디스크 경로(업로드 서빙 라우트와 공용). 런타임 경로(env)라 빌드 시 정적 분석 대상이 아니다 —
// turbopackIgnore가 없으면 Turbopack이 "동적 파일 접근"으로 보고 프로젝트 전체를 서버 트레이스에 넣는다
// (빌드마다 경고 4건. 이미지는 standalone이 아니라 산출물엔 영향 없지만 경고가 진짜 문제를 가린다).
export function uploadPath(name: string): string {
  return join(/* turbopackIgnore: true */ UPLOAD_DIR, name);
}

// 신고로 가린 회원 글의 이미지를 옮겨 두는 곳(lib/hidden-uploads) — 업로드 폴더 옆(<UPLOAD_DIR>-hidden).
// nginx는 업로드 폴더만 내주므로(location /uploads/) 여기 파일은 주소를 알아도 열리지 않는다.
export function hiddenUploadPath(name: string): string {
  return join(
    /* turbopackIgnore: true */ `${UPLOAD_DIR.replace(/\/+$/, "")}-hidden`,
    name,
  );
}

export type UploadResult = { url: string } | { error: string };

// 버퍼 헤더(매직바이트)로 실제 이미지 타입을 판별. 클라이언트 MIME 위장을 차단하기 위한 서버측 검증.
export function sniffImageType(buf: Buffer): "jpg" | "png" | "webp" | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return "jpg";
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  )
    return "png";
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  )
    return "webp";
  return null;
}

export type PreparedImage = { buf: Buffer; ext: string };

// 업로드 이미지 검증·정리(저장 전 단계). 형식·크기 검증(선언 MIME) + 매직바이트 검증(실제 내용) 후
// 위치(GPS)·기기 등 메타데이터를 제거한다(lib/strip-metadata). 구조를 따라가지 못한 파일은 거부 —
// 정보가 남았을 수 있는 원본을 공개 주소에 두지 않기 위해.
export async function prepareImage(
  file: unknown,
): Promise<PreparedImage | { error: string }> {
  if (!(file instanceof File)) return { error: "파일이 없습니다." };

  const check = checkImage(file.type, file.size);
  if (!check.ok) return { error: check.error };

  const raw = Buffer.from(await file.arrayBuffer());
  // 선언 확장자와 실제 매직바이트가 일치해야 저장(checkImage가 image/jpeg를 "jpg"로 정규화).
  const kind = sniffImageType(raw);
  if (!kind || kind !== check.ext)
    return { error: "이미지 형식이 올바르지 않습니다." };
  const buf = stripMetadata(raw, kind);
  if (!buf) return { error: "이미지 형식이 올바르지 않습니다." };
  return { buf, ext: kind };
}

// 정리된 이미지를 UUID 파일명으로 저장하고, 치수를 URL 쿼리로 실어 반환(CLS 방지).
// nginx·dev 라우트는 쿼리를 무시하고 파일을 그대로 서빙한다.
export async function writeImage(img: PreparedImage): Promise<{ url: string }> {
  const name = `${randomUUID()}.${img.ext}`;
  const dim = imageDimensions(img.buf);
  await mkdir(/* turbopackIgnore: true */ UPLOAD_DIR, { recursive: true });
  await writeFile(uploadPath(name), img.buf);
  const q = dim ? `?w=${dim.width}&h=${dim.height}` : "";
  return { url: `/uploads/${name}${q}` };
}

// 업로드 이미지 저장 공용 로직(인증 없음 — 호출부가 각자 가드).
export async function saveImage(file: unknown): Promise<UploadResult> {
  const img = await prepareImage(file);
  if ("error" in img) return img;
  return writeImage(img);
}

// `/uploads/<uuid>.<ext>[?…]` → 디스크 파일명(<uuid>.<ext>). 그 외 형태는 null(경로 조작 차단).
export function uploadNameFromUrl(url: string): string | null {
  return UPLOAD_URL_RE.exec(url)?.[1] ?? null;
}

// 업로드 파일 삭제(아바타 교체·제거 시 이전 파일 정리). best-effort — 미존재 등 에러는 무시.
// 소유 확인은 하지 않으므로 회원 경로에선 lib/uploads의 deleteOwnedUpload를 쓴다.
export async function deleteUpload(url: string): Promise<void> {
  const name = uploadNameFromUrl(url);
  if (!name) return;
  try {
    await unlink(uploadPath(name));
  } catch {
    /* 이미 없음·권한 등 무시(정리는 비차단) */
  }
}
