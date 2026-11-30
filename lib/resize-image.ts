// 업로드 전 이미지 축소(브라우저). 원본(휴대폰 사진은 수 MB·4000px급)을 그대로 올리면 80px 아바타·본문 이미지가
// 원본 그대로 내려가 대역폭·로딩을 크게 잡아먹는다. 서버(512MB~2GB 단일 컨테이너)에서 sharp로 줄이면 메모리
// 부담이 커서, 올리기 전에 브라우저 canvas로 긴 변을 maxEdge 이하로 줄이고 WebP로 인코딩한다.
// 어떤 이유로든 줄이지 못하면 원본을 그대로 돌려준다 — 형식·크기 검증은 기존처럼 서버가 한다.

const RESIZABLE = new Set(["image/jpeg", "image/png", "image/webp"]);
const KEEP_BYTES = 400 * 1024; // 이미 작고 가벼우면 다시 압축하지 않음(화질 손실·시간 낭비)
const QUALITY = 0.82;

export function fitWithin(width: number, height: number, maxEdge: number) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  };
}

type Decoded = { width: number; height: number; close?: () => void };
// 디코딩·인코딩(테스트에서 바꿔 끼울 수 있게 분리 — jsdom엔 canvas가 없다).
export type ImageCodec = {
  decode(file: File): Promise<Decoded>;
  encode(
    source: Decoded,
    width: number,
    height: number,
    type: string,
    quality: number,
  ): Promise<Blob | null>;
};

const browserCodec: ImageCodec = {
  // createImageBitmap은 EXIF 방향을 반영해 디코딩(휴대폰 세로 사진이 눕지 않게).
  decode: (file) => createImageBitmap(file),
  async encode(source, width, height, type, quality) {
    const bitmap = source as unknown as ImageBitmap;
    if (typeof OffscreenCanvas !== "undefined") {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, 0, width, height);
      return canvas.convertToBlob({ type, quality });
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, width, height);
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  },
};

export async function shrinkImage(
  file: File,
  maxEdge: number,
  codec: ImageCodec = browserCodec,
): Promise<File> {
  if (!RESIZABLE.has(file.type)) return file;
  let decoded: Decoded | undefined;
  try {
    decoded = await codec.decode(file);
    const target = fitWithin(decoded.width, decoded.height, maxEdge);
    const sameSize =
      target.width === decoded.width && target.height === decoded.height;
    if (sameSize && file.size <= KEEP_BYTES) return file;
    const blob = await codec.encode(
      decoded,
      target.width,
      target.height,
      "image/webp",
      QUALITY,
    );
    // WebP 인코딩을 지원하지 않는 브라우저는 PNG 등으로 돌려준다 → 원본 유지.
    if (!blob || blob.type !== "image/webp") return file;
    if (sameSize && blob.size >= file.size) return file; // 줄지 않으면 원본
    const name = file.name.replace(/\.[^.]+$/, "") + ".webp";
    return new File([blob], name, { type: "image/webp" });
  } catch {
    return file;
  } finally {
    decoded?.close?.();
  }
}
