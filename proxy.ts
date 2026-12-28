import { NextResponse, type NextRequest } from "next/server";
import { decrypt, SESSION_COOKIE } from "@/lib/jwt";
import { rateLimit, TOO_MANY_REQUESTS } from "@/lib/rate-limit";
import { clientIpFromXff } from "@/lib/forwarded-ip";
import {
  RATE_LIMITS,
  WINDOW_MS,
  rateBucket,
  requestKind,
} from "@/lib/request-kind";

const WINDOW_S = WINDOW_MS / 1000; // 429 재시도 안내(Retry-After·안내 문구)를 윈도우와 일치

// 문서 요청이 429일 때 보여 줄 최소 HTML(언어·제목·본문 랜드마크 포함 — 평문 응답은 lang·title 없는 빈 화면).
const TOO_MANY_HTML = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>잠시 후 다시 시도해 주세요</title></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;line-height:1.6;color:#171717;background:#fff"><main><h1 style="font-size:1.25rem">요청이 너무 많습니다</h1><p>잠시 후 다시 시도해 주세요. ${WINDOW_S}초쯤 기다린 뒤 새로고침하면 됩니다.</p></main></body></html>`;

// 전반적 요청 어뷰징 방지: IP당 WINDOW_MS(10초) 윈도우 요청 수 제한(정적 자산은 matcher에서 제외).
// 링크 프리페치·앱 내 이동(RSC)은 페이지마다 수십 건이라 별도 버킷으로 센다(lib/request-kind).
export async function proxy(req: NextRequest) {
  const ip = clientIpFromXff(req.headers.get("x-forwarded-for")) ?? "unknown";
  const kind = requestKind(req.method, req.nextUrl.pathname, req.headers);
  const bucket = rateBucket(kind);
  const { limit, windowMs } = RATE_LIMITS[bucket];
  if (!rateLimit(`${bucket}:${ip}`, limit, windowMs)) {
    const headers = { "Retry-After": String(WINDOW_S) };
    return kind === "document"
      ? new NextResponse(TOO_MANY_HTML, {
          status: 429,
          headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
        })
      : new NextResponse(TOO_MANY_REQUESTS, { status: 429, headers });
  }

  // 관리자 경로 가드(관리자 화면 + 관리자 개인용 식단 기록).
  if (
    req.nextUrl.pathname.startsWith("/admin") ||
    req.nextUrl.pathname === "/diet" ||
    req.nextUrl.pathname.startsWith("/diet/")
  ) {
    const session = await decrypt(req.cookies.get(SESSION_COOKIE)?.value);
    if (session?.role !== "admin") {
      return NextResponse.redirect(new URL("/login", req.nextUrl));
    }
  }

  // 글 상세: 원래 쿼리를 레이아웃에 넘긴다(레이아웃은 쿼리를 받지 못함) — 옛 주소 이동이 ?c= 댓글 링크를
  // 유지하게. 클라이언트가 보낸 같은 이름 헤더는 덮어써 위조할 수 없고, 레이아웃은 아는 값만 쓴다.
  if (req.nextUrl.pathname.startsWith("/feed/")) {
    const headers = new Headers(req.headers);
    headers.set("x-search", req.nextUrl.search);
    return NextResponse.next({ request: { headers } });
  }
  return NextResponse.next();
}

export const config = {
  // 정적 자산·이미지·업로드는 제외하고 동적 요청에만 적용.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icons/|apple-icon|sw.js|offline.html|manifest|uploads/|api/health(?:/|$)).*)",
  ],
};
