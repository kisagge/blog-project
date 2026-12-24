import { prisma } from "@/lib/prisma";
import { staleBackgroundTasks } from "@/lib/background-task";
import { diskStatus, writeProbe } from "@/lib/health";

// 헬스 체크. 인증·캐시 없음. 상태 문자열만 반환(내부 정보 미노출).
// - 기본(외부 감시·매일 운영 점검): DB 핑 + 예약 작업 + 디스크 여유 + 실제 쓰기. 디스크가 거의 찼거나 쓰기가 실패하면
//   503 — 외부 감시(5분 간격)가 바로 알린다. 예전엔 DB 핑만 봐 디스크가 차도 200이었다.
// - ?shallow=1(컨테이너 healthcheck·자동 복구·배포 헬스 대기): DB 핑만. 디스크가 찼다고 컨테이너를 재시작하면
//   고쳐지지 않고 재시작만 반복하므로, 재시작 판단은 "응답 불가"만 본다.
// jobs: 앱 내부 예약 작업이 기준 시간 동안 성공하지 못했으면 "stale"(200 — 매일 운영 점검이 장애 이슈로 알림).
export const dynamic = "force-dynamic";

export async function GET(req?: Request) {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    return Response.json({ status: "error", db: "down" }, { status: 503 });
  }
  if (req && new URL(req.url).searchParams.get("shallow") === "1")
    return Response.json({ status: "ok", db: "ok" });
  const [stale, disk, wrote] = await Promise.all([
    staleBackgroundTasks(),
    diskStatus().catch(() => null),
    writeProbe(),
  ]);
  const body = {
    status: "ok",
    db: "ok",
    jobs: stale.length ? "stale" : "ok",
    ...(stale.length && { staleJobs: stale }),
    disk: disk?.level ?? "unknown",
    write: wrote ? "ok" : "fail",
  };
  if (disk?.level === "full" || !wrote)
    return Response.json({ ...body, status: "error" }, { status: 503 });
  return Response.json(body);
}
