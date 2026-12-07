// 가입 이메일 인증 정책(서버·클라이언트 공용 상수 — 의존성 없음).
export const SIGNUP_CODE_TTL_MS = 10 * 60 * 1000; // 코드 유효시간
export const SIGNUP_RESEND_COOLDOWN_MS = 60 * 1000; // 같은 이메일 재발송 최소 간격(메일 폭탄 방지)
export const SIGNUP_VERIFY_WINDOW_MS = 30 * 60 * 1000; // 신청 후 인증 화면 유지 시간(단계 쿠키)
export const SIGNUP_CODE_TTL_MINUTES = SIGNUP_CODE_TTL_MS / 60_000;
