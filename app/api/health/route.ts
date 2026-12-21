import { prisma } from "@/lib/prisma";
import { staleBackgroundTasks } from "@/lib/background-task";

// 컨테이너 헬스체크용. DB 핑까지 확인해 "응답은 살아있되 DB가 죽은" 행 상태를 감지.
// 인증·캐시 없음. 상태 문자열만 반환(내부 정보 미노출).
// jobs: 앱 내부 예약 작업(예약 발행·보존 정리)이 기준 시간 동안 성공하지 못했으면 "stale" — 매일 운영 점검
// (scripts/site-check.sh)이 장애 이슈로 알린다. 상태 코드는 200 유지: 컨테이너 헬스·자동 재시작(autoheal)은
// "응답 불가"만 보고, 작업 지연으로 재시작하지 않게.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    return Response.json({ status: "error", db: "down" }, { status: 503 });
  }
  const stale = await staleBackgroundTasks();
  return Response.json(
    stale.length
      ? { status: "ok", db: "ok", jobs: "stale", staleJobs: stale }
      : { status: "ok", db: "ok", jobs: "ok" },
  );
}
