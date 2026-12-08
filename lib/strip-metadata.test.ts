// @vitest-environment node
import { describe, expect, test } from "vitest";
import { stripMetadata, jpegOrientation } from "@/lib/strip-metadata";
import { imageDimensions } from "@/lib/image-size";
import { PNG_1x1 } from "@/test/helpers";
import {
  hasSecret,
  jpegWithMetadata,
  pngWithMetadata,
  webpWithMetadata,
} from "@/test/image-fixtures";

// JPEG 세그먼트 마커 목록(SOS 전까지)
function markers(buf: Buffer): number[] {
  const out: number[] = [];
  let i = 2;
  while (i < buf.length && buf[i] === 0xff) {
    const m = buf[i + 1];
    out.push(m);
    if (m === 0xda) break;
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return out;
}

describe("stripMetadata — JPEG", () => {
  test("위치·기기·설명·XMP·IPTC·주석·EOI 뒤 보조 이미지를 모두 제거", () => {
    const src = jpegWithMetadata();
    expect(hasSecret(src).length).toBeGreaterThan(4);
    const out = stripMetadata(src, "jpg")!;
    expect(hasSecret(out)).toEqual([]);
    expect(out.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9])); // EOI로 끝남
  });

  test("방향(회전) 정보만 최소 EXIF로 남겨 세로 사진이 눕지 않게 — 리틀·빅 엔디언 모두", () => {
    for (const little of [false, true]) {
      const out = stripMetadata(
        jpegWithMetadata({ orientation: 6, little }),
        "jpg",
      )!;
      expect(jpegOrientation(out)).toBe(6);
    }
  });

  test("EXIF가 여럿이면 첫 EXIF의 방향을 따름(디코더와 같은 기준)", () => {
    const first = jpegWithMetadata({ orientation: 6 });
    const second = jpegWithMetadata({ orientation: 1 });
    const app1 = (b: Buffer) => {
      const at = b.indexOf(Buffer.from("Exif\0\0", "binary")) - 4;
      return b.subarray(at, at + 2 + b.readUInt16BE(at + 2));
    };
    // 첫 EXIF(방향 6) 뒤에 방향 1인 EXIF가 하나 더 있는 파일(뒤의 것은 원래 파일의 EXIF)
    const both = Buffer.concat([
      second.subarray(0, 2),
      app1(first),
      second.subarray(2),
    ]);
    expect(jpegOrientation(stripMetadata(both, "jpg")!)).toBe(6);
  });

  test("방향이 없거나 기본값(1)이면 EXIF 자체를 남기지 않음", () => {
    for (const orientation of [null, 1]) {
      const out = stripMetadata(jpegWithMetadata({ orientation }), "jpg")!;
      expect(markers(out)).not.toContain(0xe1);
    }
  });

  test("JFIF·색 프로필(ICC)·화상 데이터는 그대로, 치수도 유지", () => {
    const src = jpegWithMetadata();
    const out = stripMetadata(src, "jpg")!;
    expect(markers(out)).toEqual([0xe0, 0xe1, 0xe2, 0xc0, 0xda]); // JFIF·방향·ICC·SOF·SOS (MPF 색인 제거)
    expect(out.includes(Buffer.from("icc-data"))).toBe(true);
    const scan = Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]);
    expect(out.includes(scan)).toBe(true);
    expect(imageDimensions(out)).toEqual(imageDimensions(src));
  });

  test("구조가 깨진 JPEG은 null(원본을 그대로 저장하지 않음)", () => {
    const src = jpegWithMetadata();
    expect(stripMetadata(src.subarray(0, 30), "jpg")).toBeNull(); // 세그먼트 중간에서 잘림
    expect(
      stripMetadata(Buffer.from([0xff, 0xd8, 0x00, 0x01]), "jpg"),
    ).toBeNull();
  });
});

describe("stripMetadata — PNG", () => {
  test("텍스트·EXIF·시각 청크와 IEND 뒤 데이터 제거, 원본 1×1 PNG와 같아짐", () => {
    const src = pngWithMetadata();
    expect(hasSecret(src).length).toBeGreaterThan(2);
    const out = stripMetadata(src, "png")!;
    expect(hasSecret(out)).toEqual([]);
    expect(out).toEqual(PNG_1x1);
  });

  test("메타데이터 없는 PNG는 그대로, 깨진 PNG는 null", () => {
    expect(stripMetadata(PNG_1x1, "png")).toEqual(PNG_1x1);
    expect(stripMetadata(PNG_1x1.subarray(0, 20), "png")).toBeNull();
  });
});

describe("stripMetadata — WebP", () => {
  test("EXIF·XMP 청크 제거 + 확장 헤더 플래그 해제 + RIFF 크기 재계산", () => {
    const src = webpWithMetadata();
    const out = stripMetadata(src, "webp")!;
    expect(hasSecret(out)).toEqual([]);
    expect(out.readUInt32LE(4)).toBe(out.length - 8);
    expect(out[20] & 0x0c).toBe(0); // VP8X 플래그(EXIF 0x08·XMP 0x04) 꺼짐
    expect(out[20] & 0x10).toBe(0x10); // 알파 플래그는 유지
    expect(out.includes(Buffer.from("ALPH"))).toBe(true);
    expect(imageDimensions(out)).toEqual({ width: 4, height: 3 });
  });

  test("깨진 WebP는 null", () => {
    const src = webpWithMetadata();
    const broken = Buffer.from(src);
    broken.writeUInt32LE(9999, 16); // 첫 청크 크기를 파일보다 크게
    expect(stripMetadata(broken, "webp")).toBeNull();
  });
});
