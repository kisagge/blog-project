// 로그인 뒤 돌아갈 경로(?next=). 예전엔 로그인하면 늘 홈으로 가, 글을 읽다 좋아요·댓글 때문에 로그인한
// 비회원이 그 글을 다시 찾아야 했다. 사이트 안의 경로만 받는다 — "//evil", "/\\evil"(브라우저가 //로 해석),
// 절대 주소는 바깥으로 보내는 오픈 리다이렉트가 된다. 로그인·가입 화면 자체는 돌아갈 곳으로 쓰지 않는다(반복 방지).
const MAX_LEN = 512;
const AUTH_PATHS = ["/signin", "/signup", "/login", "/forgot-password"];
const BASE = "http://next-path.invalid";

export function safeNextPath(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw || raw.length > MAX_LEN) return null;
  if (!raw.startsWith("/") || raw.startsWith("//")) return null;
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return null; // 역슬래시·제어 문자
  let u: URL;
  try {
    u = new URL(raw, BASE);
  } catch {
    return null;
  }
  if (u.origin !== BASE) return null;
  if (
    AUTH_PATHS.some((p) => u.pathname === p || u.pathname.startsWith(`${p}/`))
  )
    return null;
  // 정규화된 결과도 다시 검사 — "/.//evil", "/%2e//evil", "/a/..//evil"은 입력 검사를 통과하지만
  // ".", ".."가 지워지면 "//evil"(프로토콜 상대 주소 = 바깥 사이트)이 된다.
  const out = u.pathname + u.search + u.hash;
  if (out.startsWith("//") || out.startsWith("/\\")) return null;
  return out;
}

// 로그인 화면 주소(돌아갈 경로를 붙여서). 못 쓰는 경로·홈이면 그냥 /signin.
export function signinHref(next?: string | null): string {
  const safe = safeNextPath(next);
  return safe && safe !== "/"
    ? `/signin?next=${encodeURIComponent(safe)}`
    : "/signin";
}
