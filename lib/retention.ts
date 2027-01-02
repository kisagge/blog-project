import "server-only";
import { prisma } from "@/lib/prisma";
import { startBackgroundTask, stopBackgroundTask } from "@/lib/background-task";
import { DAY_MS, kstDayOf } from "@/lib/kst";
import { pruneOrphanUploadsIn } from "@/lib/upload-cleanup";
import { sweepLegacyUploads } from "@/lib/upload-sweep";
import { closeOrphanReports } from "@/lib/reports";
import { sweepHiddenFeedImages } from "@/lib/hidden-uploads";
import { hiddenUploadPath, uploadPath } from "@/lib/save-image";
import { TASK_SKIPPED } from "@/lib/background-task";

// 계속 쌓이기만 하는 기록의 보존 기간(일). 단일 SQLite·512MB 인스턴스라 무한 증가를 막는다.
// - 조회 기록: 통계·읽기 지표는 최대 30일만 읽고 중복 판정은 당일만 본다 → 넉넉히 180일.
//   글 누적 조회수는 Feed.viewCount에 따로 있어 영향 없음.
// - 알림: 알림 센터는 30개씩 페이지로 이전 알림까지 보여준다. 읽은 알림 90일, 안 읽은 알림은 놓치지 않게 1년.
// - 감사 로그: 관리 기록이라 1년.
// - 재설정 코드: 유효 3분 + 검증 후 15분 유예라 하루 지나면 쓸 일이 없다.
// - 가입 인증: 코드는 10분 유효라 하루면 충분, 하루 안에 인증하지 않은 신청은 지워 그 이메일로 다시 가입할 수 있게.
export const RETENTION_DAYS = {
  views: 180,
  readNotifications: 90,
  unreadNotifications: 365,
  auditLogs: 365,
  resetCodes: 1,
  unverifiedSignups: 1,
  signupCodes: 1,
  publishQuotas: 2, // 하루 게시 횟수 — 오늘 것만 쓰므로 하루 지난 날짜는 불필요(KST 경계 여유 1일)
  referrers: 90, // 유입 경로(출처 도메인·하루 집계)
} as const;

export type PruneResult = {
  views: number;
  notifications: number;
  auditLogs: number;
  resetCodes: number;
  unverifiedSignups: number;
  signupCodes: number;
  publishQuotas: number;
  referrers: number;
};

// 인증하지 않고 방치된 가입 신청 정리(처리한 행 수). 기준은 처음 신청 시각이 아니라 마지막 신청(덮어쓰기 포함) 시각 —
// 예전엔 createdAt 기준이라 거절된 행을 다시 신청하면(옛 createdAt 유지) 바로 다음 정리에서 행째 지워져, 남이 그
// 이메일로 재신청만 해도 거절 이력이 사라졌다. 거절 이력이 있는 행은 지우지 않고 거절로 되돌린다.
// 지울 수 없는 행(댓글 등이 걸린 행 — FK)은 그 행만 건너뛴다: 한 문장으로 지우면 하나 때문에 이 단계 전체가 실패했다.
async function pruneUnverifiedSignups(cutoff: Date): Promise<number> {
  const stale = await prisma.user.findMany({
    where: {
      status: "pending",
      role: "member",
      emailVerifiedAt: null,
      updatedAt: { lt: cutoff },
    },
    select: { id: true, rejectedAt: true },
  });
  let done = 0;
  for (const u of stale) {
    try {
      if (u.rejectedAt)
        await prisma.user.updateMany({
          where: { id: u.id, status: "pending", emailVerifiedAt: null },
          data: { status: "rejected", signupNonce: null },
        });
      else await prisma.user.delete({ where: { id: u.id } });
      done++;
    } catch (e) {
      console.warn(
        "[retention] unverified signup 건너뜀",
        u.id,
        e instanceof Error ? e.message : String(e),
      );
    }
  }
  return done;
}

export async function pruneOldRecords(
  now: Date = new Date(),
): Promise<PruneResult> {
  const before = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const views = await prisma.view.deleteMany({
    where: {
      entityType: { in: ["feed", "df", "site"] },
      // View.day는 KST "YYYY-MM-DD" 문자열 — (entityType, day) 인덱스를 타도록 같은 형식으로 비교.
      day: { lt: kstDayOf(before(RETENTION_DAYS.views)) },
    },
  });
  const notifications = await prisma.notification.deleteMany({
    where: {
      OR: [
        {
          readAt: { not: null },
          createdAt: { lt: before(RETENTION_DAYS.readNotifications) },
        },
        { createdAt: { lt: before(RETENTION_DAYS.unreadNotifications) } },
      ],
    },
  });
  const auditLogs = await prisma.auditLog.deleteMany({
    where: { createdAt: { lt: before(RETENTION_DAYS.auditLogs) } },
  });
  const resetCodes = await prisma.passwordResetCode.deleteMany({
    where: { createdAt: { lt: before(RETENTION_DAYS.resetCodes) } },
  });
  const unverifiedSignups = await pruneUnverifiedSignups(
    before(RETENTION_DAYS.unverifiedSignups),
  );
  const signupCodes = await prisma.emailVerificationCode.deleteMany({
    where: { createdAt: { lt: before(RETENTION_DAYS.signupCodes) } },
  });
  const publishQuotas = await prisma.publishQuota.deleteMany({
    where: { day: { lt: kstDayOf(before(RETENTION_DAYS.publishQuotas)) } },
  });
  // 대량 삭제 뒤 쿼리 플래너 통계 갱신(SQLite 권장 — 바뀐 게 없으면 거의 비용 없음).
  await prisma.$executeRawUnsafe("PRAGMA optimize");
  const referrers = await prisma.referrerDaily.deleteMany({
    where: { day: { lt: kstDayOf(before(RETENTION_DAYS.referrers)) } },
  });
  return {
    views: views.count,
    notifications: notifications.count,
    auditLogs: auditLogs.count,
    resetCodes: resetCodes.count,
    unverifiedSignups,
    signupCodes: signupCodes.count,
    publishQuotas: publishQuotas.count,
    referrers: referrers.count,
  };
}

// 기존 업로드 1회 정리(위치·기기 정보 제거 + 크기 기록) — 한 번 끝나면 "done". 실패해도 다른 정리 결과는 남긴다.
async function sweepSummary(): Promise<string> {
  try {
    const s = await sweepLegacyUploads();
    if ("skipped" in s) return "done";
    return `files:${s.files},stripped:${s.stripped},sizesFilled:${s.sizesFilled},unreadable:${s.unreadable.length},failed:${s.failed}`;
  } catch (e) {
    console.error(
      "[retention] upload-sweep",
      e instanceof Error ? e.message : String(e),
    );
    return "error";
  }
}

// 단계마다 실패를 따로 받는다 — 예전엔 한 단계가 실패하면 뒤 단계(고아 업로드·신고 정리)까지 그날 통째로 건너뛰었다.
// 실패한 단계는 로그에 "error"로 남고, 끝에 모아 던져 작업 상태(lib/background-task)에 실패로 기록된다.
// 배포마다 컨테이너가 다시 떠 하루 1회가 실제론 배포 수만큼(많은 날 8번) 돌았다 → 마지막 성공(JobStatus)이
// RETENTION_MIN_GAP_MS 안이면 건너뛴다(TASK_SKIPPED — 성공으로 기록하지 않음).
export const RETENTION_MIN_GAP_MS = 20 * 60 * 60_000;

export async function runRetention(): Promise<void | typeof TASK_SKIPPED> {
  const last = await prisma.jobStatus
    .findUnique({ where: { name: TASK }, select: { lastSuccessAt: true } })
    .catch(() => null);
  if (
    last &&
    Date.now() - last.lastSuccessAt.getTime() < RETENTION_MIN_GAP_MS
  ) {
    const hours = Math.round(
      (Date.now() - last.lastSuccessAt.getTime()) / 3_600_000,
    );
    console.log(`[retention] 건너뜀 — 마지막 성공 ${hours}시간 전`);
    return TASK_SKIPPED;
  }
  const failed: string[] = [];
  async function step<T>(
    name: string,
    run: () => Promise<T>,
  ): Promise<T | null> {
    try {
      return await run();
    } catch (e) {
      failed.push(name);
      console.error(
        `[retention] ${name}`,
        e instanceof Error ? e.message : String(e),
      );
      return null;
    }
  }
  const r = await step("records", pruneOldRecords);
  // 가린 회원 글의 이미지: 공개 폴더에 남은 것은 옮긴다(숨김 때 실패·이 기능 전에 가린 글).
  const hiddenMoved = await step("hiddenImages", sweepHiddenFeedImages);
  // 어디에서도 참조하지 않는 오래된 업로드 파일(작성 취소·본문에서 뺀 이미지) — 공개·숨김 폴더를 한 번에(본문 1회 스캔).
  const pruned = await step("orphanUploads", () =>
    pruneOrphanUploadsIn(new Date(), [uploadPath(""), hiddenUploadPath("")]),
  );
  const u = pruned?.[0] ?? null;
  const hiddenPruned = pruned?.[1] ?? null;
  // 탈퇴·글 삭제로 함께 지워진 대상에 남은 대기 신고(직접 삭제 경로는 즉시 닫음).
  const orphanReports = await step("orphanReports", closeOrphanReports);
  const sweep = await sweepSummary();
  const records = r
    ? `views=${r.views} notifications=${r.notifications} auditLogs=${r.auditLogs} resetCodes=${r.resetCodes} unverifiedSignups=${r.unverifiedSignups} signupCodes=${r.signupCodes} publishQuotas=${r.publishQuotas}`
    : "records=error";
  console.log(
    `[retention] ${records} orphanUploads=${u?.deleted ?? "error"} hiddenImages=${hiddenMoved ?? "error"} hiddenOrphans=${hiddenPruned?.deleted ?? "error"} orphanReports=${orphanReports ?? "error"} uploadSweep=${sweep}`,
  );
  if (failed.length)
    throw new Error(`보존 정리 실패 단계: ${failed.join(", ")}`);
}

// 하루 1회 보존 정리. 배포마다 컨테이너가 재기동되므로 부팅 직후가 아니라 지연 후 첫 실행
// (기동·마이그레이션과 경합 회피).
const TASK = "retention";
export function startRetentionScheduler(
  run: () => Promise<unknown> = runRetention, // 테스트 주입용
  { firstDelayMs = 10 * 60_000, intervalMs = DAY_MS } = {},
): void {
  startBackgroundTask(TASK, run, { firstDelayMs, intervalMs });
}

// 스케줄러 정지(테스트 정리용).
export function stopRetentionScheduler(): void {
  stopBackgroundTask(TASK);
}
