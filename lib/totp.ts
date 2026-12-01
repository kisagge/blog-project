import { createHmac, timingSafeEqual } from "crypto";

// Google Authenticator 호환 TOTP(RFC 6238, SHA1·6자리·30초) 검증. 외부 의존성 없음.

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

// RFC 4648 base32 디코드(대문자, 패딩/공백 무시).
function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | BASE32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 0xff);
    }
  }
  return Buffer.from(out);
}

// HOTP(RFC 4226): 카운터로 6자리 코드 생성.
function hotp(key: Buffer, counter: number): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", key).update(buf).digest();
  const offset = h[h.length - 1] & 0x0f;
  const bin =
    ((h[offset] & 0x7f) << 24) |
    (h[offset + 1] << 16) |
    (h[offset + 2] << 8) |
    h[offset + 3];
  return (bin % 1_000_000).toString().padStart(6, "0");
}

const STEP_S = 30;

// 현재 시각의 코드(테스트·로컬 확인용).
export function generateTotp(secretBase32: string, now: number = Date.now()) {
  return hotp(base32Decode(secretBase32), Math.floor(now / 1000 / STEP_S));
}

// 코드가 맞으면 그 코드의 스텝(30초 단위 카운터), 아니면 null. 시계 오차 허용(window 스텝, 기본 ±1 = ±30초).
// 스텝을 돌려주는 이유: 같은 코드(=같은 스텝)를 두 번 쓰지 못하게 호출부가 사용한 스텝을 기록한다.
export function matchTotpStep(
  secretBase32: string,
  code: string,
  now: number = Date.now(),
  window = 1,
): number | null {
  const c = code.trim();
  if (!/^\d{6}$/.test(c)) return null;
  const key = base32Decode(secretBase32);
  if (key.length === 0) return null;
  const step = Math.floor(now / 1000 / STEP_S);
  const target = Buffer.from(c);
  for (let w = -window; w <= window; w++) {
    const counter = step + w;
    if (counter < 0) continue;
    const candidate = Buffer.from(hotp(key, counter));
    if (
      candidate.length === target.length &&
      timingSafeEqual(candidate, target)
    )
      return counter;
  }
  return null;
}

// 코드 검증(재사용 여부는 보지 않음 — 로그인은 matchTotpStep + 스텝 기록을 쓴다).
export function verifyTotp(
  secretBase32: string,
  code: string,
  now: number = Date.now(),
  window = 1,
): boolean {
  return matchTotpStep(secretBase32, code, now, window) !== null;
}
