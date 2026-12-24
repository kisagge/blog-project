import "server-only";
import { prisma } from "@/lib/prisma";
import { swallow } from "@/lib/log";

// 앱 내부 주기 작업(예약 발행·보존 정리) 공용. 컨테이너(next start)가 항상 떠 있는 단일 프로세스 전제라
// 외부 cron 없이 인터벌로 돌린다. 핸들은 globalThis에 두어 register 재호출·HMR에도 작업당 1개만 유지.
type Handles = {
  delay?: ReturnType<typeof setTimeout>;
  interval?: ReturnType<typeof setInterval>;
};
const g = globalThis as {
  __bgTasks?: Map<string, Handles>;
  __bgStatus?: Map<string, Status>;
};
const tasks = () => (g.__bgTasks ??= new Map());

// 작업 상태(헬스 체크용): 마지막 성공 시각. 예전엔 실패가 로그 한 줄로만 남아(컨테이너 로그는 회전)
// 보존 정리·예약 발행이 며칠씩 실패해도 알 수 없었다. 기준 시간(staleAfterMs) 동안 한 번도 성공하지 못하면 stale.
type Status = {
  since: number;
  lastSuccess?: number;
  staleAfterMs: number;
  persist: boolean;
};
const status = () => (g.__bgStatus ??= new Map());
const MIN_STALE_MS = 10 * 60_000; // 짧은 주기 작업도 한두 번 실패로 경보가 나지 않게
// 이 주기 이상인 작업은 마지막 성공을 DB(JobStatus)에도 남긴다 — 하루 주기 작업은 배포·재시작이 기준(약 48시간)보다
// 잦으면 메모리 기록이 매번 초기화돼, 계속 실패해도 stale이 뜨지 않았다. 짧은 작업(예약 발행 2분)은 쓰기를 아끼려 메모리만.
const PERSIST_MIN_INTERVAL_MS = 60 * 60_000;

// 기준 시간 동안 성공하지 못한 작업 이름. 마지막 성공은 메모리와 DB 중 최근 것, 둘 다 없으면 이 프로세스 시작부터.
export async function staleBackgroundTasks(
  now: number = Date.now(),
): Promise<string[]> {
  const entries = [...status()];
  const persisted = new Map<string, number>();
  const names = entries.filter(([, s]) => s.persist).map(([k]) => k);
  if (names.length)
    try {
      for (const r of await prisma.jobStatus.findMany({
        where: { name: { in: names } },
      }))
        persisted.set(r.name, r.lastSuccessAt.getTime());
    } catch {
      // DB를 못 읽으면 메모리 기록으로만 판단(헬스 체크 자체가 DB 상태를 따로 본다)
    }
  return entries
    .filter(([key, s]) => {
      const last = Math.max(s.lastSuccess ?? 0, persisted.get(key) ?? 0);
      return now - (last || s.since) > s.staleAfterMs;
    })
    .map(([key]) => key);
}

// run을 첫 실행(firstDelayMs 후, 0이면 즉시) 뒤 intervalMs마다 실행. 오류는 swallow(tag)로 로그만.
// 같은 key가 이미 돌고 있으면 무시(중복 시작 방지).
// 작업이 "이번엔 할 일이 없어 건너뜀"을 알릴 때 돌려주는 값(성공으로 기록하지 않음).
export const TASK_SKIPPED = Symbol("task-skipped");

export function startBackgroundTask(
  key: string,
  run: () => Promise<unknown>,
  { firstDelayMs, intervalMs }: { firstDelayMs: number; intervalMs: number },
): void {
  if (tasks().has(key)) return;
  const st: Status = {
    since: Date.now(),
    // 주기 두 번 + 첫 실행 대기를 넘기도록(하루 1회 작업이 한 번 실패한 정도로는 경보 안 남)
    staleAfterMs: Math.max(2 * intervalMs + firstDelayMs, MIN_STALE_MS),
    persist: intervalMs >= PERSIST_MIN_INTERVAL_MS,
  };
  status().set(key, st);
  const tick = () =>
    void run().then(
      (result) => {
        // 작업이 스스로 건너뛰었으면(최근에 이미 돎) 성공으로 기록하지 않는다 — 기록하면 건너뛸 때마다 마지막 성공이
        // 앞으로 밀려 영영 실제로 돌지 않는다.
        if (result === TASK_SKIPPED) return;
        st.lastSuccess = Date.now();
        if (st.persist)
          void prisma.jobStatus
            .upsert({
              where: { name: key },
              create: { name: key, lastSuccessAt: new Date(st.lastSuccess) },
              update: { lastSuccessAt: new Date(st.lastSuccess) },
            })
            .catch(swallow(`scheduler:${key}:persist`));
      },
      swallow(`scheduler:${key}`),
    );
  const h: Handles = {};
  if (firstDelayMs <= 0) tick();
  else {
    h.delay = setTimeout(tick, firstDelayMs);
    h.delay.unref?.();
  }
  h.interval = setInterval(tick, intervalMs);
  h.interval.unref?.(); // 테스트/종료 시 프로세스 잔류 방지
  tasks().set(key, h);
}

// 작업 정지(테스트 정리용).
export function stopBackgroundTask(key: string): void {
  const h = tasks().get(key);
  if (!h) return;
  if (h.delay) clearTimeout(h.delay);
  if (h.interval) clearInterval(h.interval);
  tasks().delete(key);
  status().delete(key);
}
