// 인메모리 고정 윈도우 속도 제한. proxy(Node 런타임, 단일 프로세스)에서 모듈 상태 유지.
type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();
let lastSweep = 0;
const MAX_BUCKETS = 50_000; // 메모리 상한(≈수 MB) — 고유 키 폭주(공격) 시 OOM 안전밸브.

// 현재 버킷 수(관측·테스트용).
export function bucketCount(): number {
  return buckets.size;
}

// key당 windowMs 동안 limit회까지 허용. 허용이면 true, 초과면 false.
// now는 테스트용 주입(기본 Date.now()).
export function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now(),
): boolean {
  // 가끔(또는 상한 초과 시) 만료 버킷 정리(메모리 누수 방지).
  if (now - lastSweep > 60_000 || buckets.size >= MAX_BUCKETS) {
    lastSweep = now;
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
    // 만료분 정리 후에도 상한 초과면(병적 폭주=공격) 가장 오래 전에 생긴 키부터 초과분만 제거 — OOM 방지.
    // (전체 비우기는 공격자가 고유 키를 쏟아 다른 사용자의 한도까지 초기화하는 수단이 되므로 쓰지 않는다.)
    // 상한의 90%까지 한 번에 비워, 폭주 중 매 요청이 전체 순회(O(n))를 반복하지 않게 한다.
    if (buckets.size >= MAX_BUCKETS) {
      let excess = buckets.size - Math.floor(MAX_BUCKETS * 0.9);
      for (const k of buckets.keys()) {
        if (excess-- <= 0) break;
        buckets.delete(k);
      }
    }
  }
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (b.count >= limit) return false;
  b.count++;
  return true;
}

// 레이트리밋 초과 시 액션이 돌려줄 메시지(전역 proxy 429와 동일 문구).
export const TOO_MANY_REQUESTS =
  "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.";

// 민감 액션별 한도(접두사로 키 분리). 단일 컨테이너라 인메모리 한도로 충분.
export const ACTION_LIMITS = {
  signin: { limit: 10, windowMs: 5 * 60_000 }, // 로그인 브루트포스
  withdraw: { limit: 5, windowMs: 10 * 60_000 }, // 회원 탈퇴(비밀번호 재확인 대입 방지, 회원당)
  passwordChange: { limit: 5, windowMs: 10 * 60_000 }, // 비밀번호 변경(현재 비밀번호 대입 방지, 회원당)
  signup: { limit: 5, windowMs: 10 * 60_000 }, // 가입 스팸
  passwordReset: { limit: 5, windowMs: 10 * 60_000 }, // 코드 요청(이메일당 60s 쿨다운은 별개)
  // 재설정 코드 무차별 대입 방지: 코드당 5회 제한만으론 재발급(60s마다)으로 시도를 계속 늘릴 수 있어
  // 이메일당 발급·검증 자체를 묶는다(IP를 바꿔도 이메일 키로 걸림).
  resetIssue: { limit: 10, windowMs: 60 * 60_000 }, // 이메일당 코드 발급(요청+재전송)
  resetVerifyEmail: { limit: 10, windowMs: 60 * 60_000 }, // 이메일당 코드 검증
  resetVerifyIp: { limit: 20, windowMs: 10 * 60_000 }, // IP당 코드 검증(여러 이메일 두드리기)
  smtpTest: { limit: 5, windowMs: 10 * 60_000 }, // 관리자 테스트 메일(외부 발송 남용 방지)
  // 가입 이메일 인증 코드 — 재설정 코드와 같은 이유로 이메일당 발급·확인과 IP당 확인을 묶는다.
  signupCodeIssue: { limit: 10, windowMs: 60 * 60_000 }, // 이메일당 코드 발급(신청+재전송)
  signupVerifyEmail: { limit: 10, windowMs: 60 * 60_000 }, // 이메일당 코드 확인
  signupVerifyIp: { limit: 20, windowMs: 10 * 60_000 }, // IP당 코드 확인
  adminLogin: { limit: 5, windowMs: 15 * 60_000 }, // 관리자 로그인 브루트포스(TOTP 미설정 시 비밀번호만)
  // 관리자 로그인 전체(모든 IP 합산) — IP를 바꿔 가며 나눠 대입해도 전체 시도 수가 묶인다.
  adminLoginGlobal: { limit: 30, windowMs: 15 * 60_000 },
  // 회원 로그인 이메일당 — IP를 바꿔 가며 한 계정의 비밀번호를 대입하지 못하게(IP당 signin과 별개).
  signinEmail: { limit: 10, windowMs: 15 * 60_000 },
  report: { limit: 10, windowMs: 10 * 60_000 }, // 신고 남용
  avatarUpload: { limit: 20, windowMs: 10 * 60_000 }, // 회원 아바타 업로드(디스크 채우기 방지)
  postImageUpload: { limit: 30, windowMs: 10 * 60_000 }, // 회원 본문 이미지 업로드(여러 장 가능)
  follow: { limit: 60, windowMs: 10 * 60_000 }, // 팔로우/언팔로우 토글 남용 방지
  mute: { limit: 60, windowMs: 10 * 60_000 }, // 숨기기/해제 토글 남용 방지
  comment: { limit: 30, windowMs: 10 * 60_000 }, // 회원 댓글 작성(도배·멘션 알림 남발 방지)
  // 좋아요·반응·북마크 토글(합산, 회원당) — 토글마다 쓰기·캐시 무효화·그 글을 보는 모든 뷰어에게 실시간 이벤트.
  react: { limit: 120, windowMs: 10 * 60_000 },
  commentEdit: { limit: 30, windowMs: 10 * 60_000 }, // 댓글 수정·삭제(회원당) — 같은 이유

  view: { limit: 60, windowMs: 10 * 60_000 }, // IP당 조회 기록(쿠키 없이 반복 호출로 조회수 부풀리기 방지)
  pushSubscribe: { limit: 20, windowMs: 10 * 60_000 }, // 회원 푸시 구독 등록(구독 교체 난타 방지)
  // 회원 쓰기 경로(회원당) — 닉네임을 계속 바꿔 가며 괴롭히기, 큰 본문 수정 난타(파싱·태그 트랜잭션) 방지
  block: { limit: 20, windowMs: 10 * 60_000 }, // 회원 차단·해제(토글 난타 방지)
  profileUpdate: { limit: 10, windowMs: 10 * 60_000 }, // 프로필(닉네임·소개·아바타) 저장
  postWrite: { limit: 30, windowMs: 10 * 60_000 }, // 글 쓰기·수정·임시저장·삭제·게시 취소 합산
  notificationPrefs: { limit: 20, windowMs: 10 * 60_000 }, // 알림 설정 저장
  dataExport: { limit: 5, windowMs: 60 * 60_000 }, // 내 데이터 내려받기(글·댓글을 모두 읽는 무거운 요청)
} as const;

// 차감한 1회를 돌려준다 — 시도는 먼저 차감해(동시 요청도 한도를 넘지 못하게) 성공하면 돌려주는 식으로
// "실패만 세기". 맞는 로그인이 한도를 쓰지 않는다.
export function refundRateLimit(key: string, now: number = Date.now()): void {
  const b = buckets.get(key);
  if (b && b.resetAt > now && b.count > 0) b.count--;
}

export function refundAction(
  scope: keyof typeof ACTION_LIMITS,
  id: string,
): void {
  refundRateLimit(`${scope}:${id}`);
}

// 액션 레이트리밋. 허용이면 true. id는 IP(비로그인) 또는 userId(로그인).
export function allowAction(
  scope: keyof typeof ACTION_LIMITS,
  id: string,
): boolean {
  const { limit, windowMs } = ACTION_LIMITS[scope];
  return rateLimit(`${scope}:${id}`, limit, windowMs);
}
