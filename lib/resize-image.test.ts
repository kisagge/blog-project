import { describe, expect, test, vi } from "vitest";
import { fitWithin, shrinkImage, type ImageCodec } from "@/lib/resize-image";

const MB = 1024 * 1024;
const fileOf = (type: string, size: number, name = "photo.jpg") =>
  new File([new Uint8Array(size)], name, { type });

// 가짜 코덱: decode는 주어진 치수, encode는 지정 크기의 blob.
function codec(
  dims: { width: number; height: number },
  outSize = 200_000,
  outType = "image/webp",
) {
  return {
    decode: vi.fn(async () => ({ ...dims, close: vi.fn() })),
    encode: vi.fn(
      async () => new Blob([new Uint8Array(outSize)], { type: outType }),
    ),
  } satisfies ImageCodec;
}

describe("fitWithin", () => {
  test("긴 변을 maxEdge에 맞추고 비율 유지, 작으면 그대로", () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });
});

describe("shrinkImage", () => {
  test("큰 사진은 긴 변 maxEdge로 줄여 WebP로(파일명 확장자도 .webp)", async () => {
    const c = codec({ width: 4000, height: 3000 });
    const out = await shrinkImage(fileOf("image/jpeg", 8 * MB), 1600, c);
    expect(c.encode).toHaveBeenCalledWith(
      expect.anything(),
      1600,
      1200,
      "image/webp",
      0.82,
    );
    expect(out.type).toBe("image/webp");
    expect(out.name).toBe("photo.webp");
    expect(out.size).toBe(200_000);
  });

  test("이미 작고 가벼운 이미지는 다시 압축하지 않음", async () => {
    const c = codec({ width: 800, height: 600 });
    const f = fileOf("image/png", 100_000, "shot.png");
    expect(await shrinkImage(f, 1600, c)).toBe(f);
    expect(c.encode).not.toHaveBeenCalled();
  });

  test("다시 압축한 결과가 더 크면 원본 유지(치수가 그대로일 때)", async () => {
    const c = codec({ width: 1000, height: 800 }, 900_000);
    const f = fileOf("image/jpeg", 600_000);
    expect(await shrinkImage(f, 1600, c)).toBe(f);
  });

  test("이미지가 아니거나, 디코딩 실패·WebP 인코딩 미지원이면 원본 그대로(서버 검증에 맡김)", async () => {
    const c1 = codec({ width: 4000, height: 3000 });
    const gif = fileOf("image/gif", 2 * MB, "a.gif");
    expect(await shrinkImage(gif, 1600, c1)).toBe(gif);
    expect(c1.decode).not.toHaveBeenCalled();

    const broken = {
      ...codec({ width: 1, height: 1 }),
      decode: vi.fn(async () => Promise.reject(new Error("bad"))),
    };
    const f = fileOf("image/jpeg", 6 * MB);
    expect(await shrinkImage(f, 1600, broken)).toBe(f);

    const noWebp = codec({ width: 4000, height: 3000 }, 200_000, "image/png"); // 미지원 브라우저는 PNG로 돌려줌
    expect(await shrinkImage(f, 1600, noWebp)).toBe(f);
  });
});
