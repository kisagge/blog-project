// 업로드 이미지의 메타데이터 제거. 휴대폰 사진엔 촬영 위치(GPS)·기기·시각이 EXIF/XMP로 박혀 있어
// 원본을 그대로 공개 주소에 두면 누구나 내려받아 위치를 읽을 수 있다. 화상 데이터는 건드리지 않고
// (재인코딩 없음 — 화질·용량 그대로) 메타데이터 덩어리만 빼서 다시 잇는다.
// 구조를 끝까지 따라가지 못한 파일은 null — 정보가 남았을 수 있는 원본을 저장하지 않기 위해 호출부가 거부한다.

export type ImageKind = "jpg" | "png" | "webp";

export function stripMetadata(buf: Buffer, kind: ImageKind): Buffer | null {
  try {
    if (kind === "jpg") return stripJpeg(buf);
    if (kind === "png") return stripPng(buf);
    return stripWebp(buf);
  } catch {
    return null; // 경계 밖 읽기 등 — 깨진 파일
  }
}

// ── JPEG ──
// 지움: APP1(EXIF·XMP), APP13(IPTC), COM(주석), APP2 중 MPF(EOI 뒤 보조 이미지 색인), EOI 뒤 덧붙은 데이터
// (휴대폰이 깊이·HDR 맵을 자체 EXIF와 함께 붙인다). 남김: JFIF·ICC 색 프로필·Adobe 등 표시에 필요한 세그먼트.
// EXIF의 방향(회전) 값은 지우면 세로 사진이 눕혀 보이므로 그것만 담은 최소 EXIF로 다시 넣는다.
const isRst = (m: number) => m >= 0xd0 && m <= 0xd7;

function stripJpeg(buf: Buffer): Buffer | null {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  const out: Buffer[] = [buf.subarray(0, 2)];
  let exifAt = 1; // 방향 EXIF를 끼울 위치(JFIF가 맨 앞이면 그 뒤)
  let orientation: number | null = null; // 첫 EXIF의 값(디코더도 첫 EXIF를 따른다)
  let sawScan = false;
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) return null;
    const m = buf[i + 1];
    if (m === 0xff) {
      i++; // 채움 바이트
      continue;
    }
    if (m === 0xd9) {
      out.push(buf.subarray(i, i + 2)); // EOI — 뒤에 붙은 데이터는 버린다
      break;
    }
    if (isRst(m) || m === 0x01) {
      out.push(buf.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (i + 4 > buf.length) return null;
    const end = i + 2 + buf.readUInt16BE(i + 2);
    if (end > buf.length || end < i + 4) return null;
    const seg = buf.subarray(i, end);
    const body = seg.subarray(4);
    if (m === 0xe1) {
      orientation ??= readExifOrientation(body);
    } else if (
      m !== 0xed &&
      m !== 0xfe &&
      !(m === 0xe2 && body.subarray(0, 4).toString("binary") === "MPF\0")
    ) {
      out.push(seg);
      if (m === 0xe0 && out.length === 2) exifAt = 2;
    }
    i = end;
    if (m === 0xda) {
      // 스캔(압축 화상) 데이터: 다음 마커까지 그대로 복사(FF00 스터핑·RST는 데이터의 일부)
      sawScan = true;
      let j = i;
      while (j < buf.length) {
        if (buf[j] === 0xff && j + 1 < buf.length) {
          const n = buf[j + 1];
          if (n !== 0x00 && !isRst(n) && n !== 0xff) break;
          j += n === 0xff ? 1 : 2;
        } else j++;
      }
      out.push(buf.subarray(i, j));
      i = j;
    }
  }
  if (!sawScan) return null;
  if (orientation !== null && orientation !== 1)
    out.splice(exifAt, 0, orientationExif(orientation));
  return Buffer.concat(out);
}

// APP1 본문("Exif\0\0" + TIFF)에서 IFD0의 Orientation(0x0112) 값. 없거나 EXIF가 아니면 null.
function readExifOrientation(body: Buffer): number | null {
  if (body.subarray(0, 6).toString("binary") !== "Exif\0\0") return null;
  const t = body.subarray(6);
  const order = t.subarray(0, 2).toString("binary");
  if (order !== "II" && order !== "MM") return null;
  const le = order === "II";
  const u16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const u32 = (o: number) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  const ifd = u32(4);
  const count = u16(ifd);
  for (let k = 0; k < count; k++) {
    const e = ifd + 2 + k * 12;
    if (u16(e) === 0x0112 && u16(e + 2) === 3) {
      const v = u16(e + 8);
      return v >= 1 && v <= 8 ? v : null;
    }
  }
  return null;
}

// 방향 태그 하나만 담은 APP1 세그먼트(빅 엔디언 TIFF).
function orientationExif(orientation: number): Buffer {
  const tiff = Buffer.alloc(26);
  tiff.write("MM", 0, "binary");
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4); // IFD0 위치
  tiff.writeUInt16BE(1, 8); // 항목 1개
  tiff.writeUInt16BE(0x0112, 10); // Orientation
  tiff.writeUInt16BE(3, 12); // SHORT
  tiff.writeUInt32BE(1, 14);
  tiff.writeUInt16BE(orientation, 18);
  // 22~25: 다음 IFD 없음(0)
  const body = Buffer.concat([Buffer.from("Exif\0\0", "binary"), tiff]);
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
}

// 테스트·검증용: 저장된 JPEG의 방향 값(없으면 1).
export function jpegOrientation(buf: Buffer): number {
  let i = 2;
  while (i + 4 <= buf.length && buf[i] === 0xff && buf[i + 1] !== 0xda) {
    const end = i + 2 + buf.readUInt16BE(i + 2);
    if (buf[i + 1] === 0xe1) {
      const o = readExifOrientation(buf.subarray(i + 4, end));
      if (o) return o;
    }
    i = end;
  }
  return 1;
}

// ── PNG ──
// 지움: tEXt·zTXt·iTXt(설명·XMP), eXIf(EXIF), tIME(수정 시각), IEND 뒤 데이터. 나머지 청크는 그대로.
const PNG_DROP = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);

function stripPng(buf: Buffer): Buffer | null {
  const out: Buffer[] = [buf.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= buf.length) {
    const end = i + 12 + buf.readUInt32BE(i);
    if (end > buf.length) return null;
    const type = buf.subarray(i + 4, i + 8).toString("latin1");
    if (!PNG_DROP.has(type)) out.push(buf.subarray(i, end));
    if (type === "IEND") return Buffer.concat(out);
    i = end;
  }
  return null; // IEND 없음 — 잘린 파일
}

// ── WebP ──
// 지움: EXIF·"XMP " 청크. 확장 헤더(VP8X)의 EXIF(0x08)·XMP(0x04) 플래그를 끄고 RIFF 전체 크기를 다시 쓴다.
function stripWebp(buf: Buffer): Buffer | null {
  const out: Buffer[] = [];
  let i = 12;
  while (i + 8 <= buf.length) {
    const fourcc = buf.subarray(i, i + 4).toString("latin1");
    const size = buf.readUInt32LE(i + 4);
    const dataEnd = i + 8 + size;
    if (dataEnd > buf.length) return null;
    if (fourcc !== "EXIF" && fourcc !== "XMP ") {
      const chunk = Buffer.from(buf.subarray(i, dataEnd));
      if (fourcc === "VP8X" && size >= 1) chunk[8] &= ~(0x08 | 0x04);
      out.push(chunk);
      if (size % 2) out.push(Buffer.from([0])); // 청크는 짝수 길이로 정렬
    }
    i = dataEnd + (size % 2);
  }
  if (out.length === 0) return null;
  const body = Buffer.concat(out);
  const head = Buffer.alloc(12);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(body.length + 4, 4);
  head.write("WEBP", 8, "latin1");
  return Buffer.concat([head, body]);
}
