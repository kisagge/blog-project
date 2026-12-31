import type { Instrumentation } from "next";

// Next 서버 부팅 시 1회 실행(런타임별). 예약 발행·보존 정리를 앱 내부 인터벌로 돌려
// 외부 cron(GitHub/호스트)·CRON_SECRET 없이 동작하게 한다.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return; // edge 런타임 제외
  // 운영에서 비밀값이 비었거나 예시값이면 기동을 멈춘다 — 배포 헬스 대기가 실패로 잡아낸다.
  if (process.env.NODE_ENV === "production") {
    const { productionSecretProblems } = await import("@/lib/env-check");
    const problems = productionSecretProblems(process.env);
    if (problems.length > 0)
      throw new Error(`[env-check] ${problems.join(" / ")}`);
    const { adminPasswordWarnings } = await import("@/lib/env-check");
    for (const w of adminPasswordWarnings(process.env))
      console.warn(`[env-check] ${w}`);
  }
  // 기존 회원 닉네임 비교 키 채우기(키 없는 행만 — 채운 뒤엔 조회 한 번). 실패해도 기동은 계속.
  try {
    const { backfillNicknameKeys } = await import("@/lib/nickname-backfill");
    const r = await backfillNicknameKeys();
    if (r.filled || r.collisions)
      console.log(
        `[nickname-backfill] filled=${r.filled} collisions=${r.collisions}`,
      );
  } catch (e) {
    console.error(
      "[nickname-backfill]",
      e instanceof Error ? e.message : String(e),
    );
  }
  // 종료 신호에 열린 SSE 스트림을 닫아 next start의 정상 종료가 막히지 않게(배포·자동 재시작 때 502 시간 단축).
  const { installSseShutdown } = await import("@/lib/sse");
  installSseShutdown();
  const { startPublishScheduler } = await import("@/lib/scheduled");
  startPublishScheduler();
  const { startRetentionScheduler } = await import("@/lib/retention");
  startRetentionScheduler();
  // 식단·체중 기록 알림(관리자 개인용 웹 푸시) — 켜 둔 경우에만 보냄
  const { startDietReminderScheduler } = await import("@/lib/diet-reminder");
  startDietReminderScheduler();
}

// 서버 오류 요청 맥락. next start는 오류 스택·digest를 이미 컨테이너 로그에 찍지만 어느 요청에서
// 났는지는 남기지 않는다 → 메서드·경로·라우트·digest를 한 줄로 덧붙여 화면에 보인 digest와 대조한다.
// 경로의 쿼리는 버린다(토큰 등 민감값이 로그에 남지 않게). 스택은 Next 출력과 중복이라 생략.
export const onRequestError: Instrumentation.onRequestError = async (
  err,
  request,
  context,
) => {
  const digest =
    typeof err === "object" && err !== null && "digest" in err
      ? String(err.digest)
      : "-";
  const path = request.path.split("?")[0];
  console.error(
    `[request-error] ${request.method} ${path} route=${context.routePath} type=${context.routeType} digest=${digest}`,
  );
};
