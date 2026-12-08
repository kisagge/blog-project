// 메타데이터(위치·기기·설명)가 박힌 테스트 이미지 생성기. 각 비밀 문자열이 결과물에 남는지로 제거 여부를 검사한다.
import { crc32 } from "zlib";
import { PNG_1x1 } from "@/test/helpers";

export const SECRETS = [
  "GPS-SECRET",
  "CAMERA-SECRET",
  "XMP-SECRET",
  "COMMENT-SECRET",
  "IPTC-SECRET",
  "TRAILER-SECRET",
];

const seg = (marker: number, data: Buffer) => {
  const head = Buffer.alloc(4);
  head[0] = 0xff;
  head[1] = marker;
  head.writeUInt16BE(data.length + 2, 2);
  return Buffer.concat([head, data]);
};

// TIFF(EXIF) 블록: IFD0 = 설명(ascii)·방향(short)·GPS IFD 포인터, GPS IFD = 위도 표기 + 비밀 문자열.
function exifTiff(orientation: number | null, little: boolean): Buffer {
  const b = Buffer.alloc(200);
  const u16 = (v: number, o: number) =>
    little ? b.writeUInt16LE(v, o) : b.writeUInt16BE(v, o);
  const u32 = (v: number, o: number) =>
    little ? b.writeUInt32LE(v, o) : b.writeUInt32BE(v, o);
  b.write(little ? "II" : "MM", 0, "ascii");
  u16(42, 2);
  u32(8, 4);
  const entries: [number, number, number, number][] = [
    [0x010e, 2, 14, 100], // ImageDescription → 오프셋 100
  ];
  if (orientation !== null) entries.push([0x0112, 3, 1, orientation]);
  entries.push([0x8825, 4, 1, 130]); // GPS IFD → 오프셋 130
  u16(entries.length, 8);
  entries.forEach(([tag, type, count, value], k) => {
    const o = 10 + k * 12;
    u16(tag, o);
    u16(type, o + 2);
    u32(count, o + 4);
    if (type === 3) u16(value, o + 8);
    else u32(value, o + 8);
  });
  u32(0, 10 + entries.length * 12);
  b.write("CAMERA-SECRET\0", 100, "ascii");
  u16(1, 130); // GPS IFD 항목 1개
  u16(0x001b, 132); // GPSProcessingMethod
  u16(2, 134);
  u32(11, 136);
  u32(160, 140);
  u32(0, 144);
  b.write("GPS-SECRET\0", 160, "ascii");
  return b;
}

// 실제 구조를 갖춘 3×2 JPEG(SOF0 치수 포함). 방향 null이면 EXIF에 방향 태그 없음.
export function jpegWithMetadata({
  orientation = 6 as number | null,
  little = false,
  icc = true,
} = {}): Buffer {
  const jfif = seg(
    0xe0,
    Buffer.from([0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]),
  );
  const exif = seg(
    0xe1,
    Buffer.concat([
      Buffer.from("Exif\0\0", "binary"),
      exifTiff(orientation, little),
    ]),
  );
  const xmp = seg(
    0xe1,
    Buffer.from("http://ns.adobe.com/xap/1.0/\0<x>XMP-SECRET</x>", "binary"),
  );
  const iccSeg = seg(
    0xe2,
    Buffer.from("ICC_PROFILE\0\x01\x01icc-data", "binary"),
  );
  const mpf = seg(0xe2, Buffer.from("MPF\0mpf-index", "binary"));
  const iptc = seg(0xed, Buffer.from("Photoshop 3.0\0IPTC-SECRET", "binary"));
  const com = seg(0xfe, Buffer.from("COMMENT-SECRET", "binary"));
  const sof = seg(0xc0, Buffer.from([8, 0, 2, 0, 3, 1, 1, 0x11, 0]));
  const sos = seg(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0]));
  const scan = Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]); // 바이트 스터핑·RST 포함
  const eoi = Buffer.from([0xff, 0xd9]);
  // 휴대폰이 EOI 뒤에 붙이는 보조 이미지(깊이·HDR 맵) — 자체 EXIF를 가질 수 있다
  const trailer = Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe1, Buffer.from("Exif\0\0TRAILER-SECRET", "binary")),
    eoi,
  ]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jfif,
    exif,
    xmp,
    ...(icc ? [iccSeg] : []),
    mpf,
    iptc,
    com,
    sof,
    sos,
    scan,
    eoi,
    trailer,
  ]);
}

const pngChunk = (type: string, data: Buffer) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

// 1×1 PNG의 IEND 앞에 텍스트·EXIF·시각 청크를 끼워 넣음(+IEND 뒤 덧붙인 데이터).
export function pngWithMetadata(): Buffer {
  const iendAt = PNG_1x1.length - 12;
  return Buffer.concat([
    PNG_1x1.subarray(0, iendAt),
    pngChunk("tEXt", Buffer.from("Comment\0COMMENT-SECRET", "latin1")),
    pngChunk(
      "iTXt",
      Buffer.from("XML:com.adobe.xmp\0\0\0\0\0XMP-SECRET", "latin1"),
    ),
    pngChunk("zTXt", Buffer.from("Raw\0\0IPTC-SECRET", "latin1")),
    pngChunk("eXIf", exifTiff(6, false)),
    pngChunk("tIME", Buffer.from([7, 0xea, 12, 8, 1, 2, 3])),
    PNG_1x1.subarray(iendAt),
    Buffer.from("TRAILER-SECRET", "latin1"),
  ]);
}

const riffChunk = (fourcc: string, data: Buffer) => {
  const head = Buffer.alloc(8);
  head.write(fourcc, 0, "ascii");
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([
    head,
    data,
    data.length % 2 ? Buffer.from([0]) : Buffer.alloc(0),
  ]);
};

// VP8X(확장 헤더, EXIF·XMP 플래그 켬) + 이미지 청크 + EXIF·XMP 청크인 4×3 WebP.
export function webpWithMetadata(): Buffer {
  const vp8x = Buffer.alloc(10);
  vp8x[0] = 0x08 | 0x04 | 0x10; // EXIF·XMP·알파
  vp8x.writeUIntLE(4 - 1, 4, 3);
  vp8x.writeUIntLE(3 - 1, 7, 3);
  const body = Buffer.concat([
    riffChunk("VP8X", vp8x),
    riffChunk("ALPH", Buffer.from([0, 1, 2])), // 홀수 길이 → 패딩
    riffChunk("VP8L", Buffer.from([0x2f, 3, 0x80, 0, 0])),
    riffChunk(
      "EXIF",
      Buffer.concat([exifTiff(6, true), Buffer.from("GPS-SECRET")]),
    ),
    riffChunk("XMP ", Buffer.from("<x>XMP-SECRET</x>")),
  ]);
  const head = Buffer.alloc(12);
  head.write("RIFF", 0, "ascii");
  head.writeUInt32LE(body.length + 4, 4);
  head.write("WEBP", 8, "ascii");
  return Buffer.concat([head, body]);
}

export const hasSecret = (buf: Buffer) =>
  SECRETS.filter((s) => buf.includes(Buffer.from(s, "latin1")));
