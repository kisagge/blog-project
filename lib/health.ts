import "server-only";
import { statfs } from "fs/promises";
import { dirname } from "path";
import { prisma } from "@/lib/prisma";

// 헬스 체크의 깊은 항목 — 디스크 여유·실제 쓰기. 예전 헬스는 DB 핑(SELECT 1)만 봐서 디스크가 차 쓰기가 실패해도
// 200이었다(디스크 점검은 하루 1회 운영 점검뿐 — 늦게 돌면 알기까지 하루 넘게). 이 서버는 디스크 부족 장애를 겪었다.

export type DiskLevel = "ok" | "low" | "full";

// 남은 용량(절대값) 우선 — 비율만 보면 큰 디스크는 넉넉해도 full로 나온다(460GB 중 13GB 남음 = 3%, 실측).
// full(503 — 외부 감시 알림): 1GB 미만(배포가 받는 이미지 약 900MB도 못 받음) 또는 2% 미만.
// low(200, 표시만): 3GB 미만 또는 10% 미만.
export function classifyDisk(d: {
  freePct: number;
  freeMb: number;
}): DiskLevel {
  if (d.freeMb < 1024 || d.freePct < 2) return "full";
  if (d.freeMb < 3072 || d.freePct < 10) return "low";
  return "ok";
}

// DB 파일이 있는 볼륨(업로드·백업도 같은 /data). DATABASE_URL이 file: 경로가 아니면 작업 폴더.
function dataDir(): string {
  const url = process.env.DATABASE_URL ?? "";
  return url.startsWith("file:") ? dirname(url.slice(5)) : process.cwd();
}

export async function diskStatus(path: string = dataDir()) {
  const s = await statfs(path);
  const freePct = s.blocks > 0 ? (s.bavail / s.blocks) * 100 : 100;
  const freeMb = (s.bavail * s.bsize) / 1024 / 1024;
  return {
    level: classifyDisk({ freePct, freeMb }),
    freePct: Math.round(freePct),
    freeMb: Math.round(freeMb),
  };
}

// 실제로 한 행을 써 본다(JobStatus "health-probe") — 디스크가 차거나 DB가 잠겨 쓰기만 실패하는 상태를 잡는다.
// 외부 감시가 자주 불러도 쓰기는 PROBE_INTERVAL_MS에 한 번(그 사이엔 지난 결과).
const PROBE_INTERVAL_MS = 60_000;
const g = globalThis as unknown as {
  __healthProbe?: { at: number; ok: boolean };
};

export async function writeProbe(now: number = Date.now()): Promise<boolean> {
  const last = g.__healthProbe;
  if (last && now - last.at < PROBE_INTERVAL_MS) return last.ok;
  let ok = true;
  try {
    await prisma.jobStatus.upsert({
      where: { name: "health-probe" },
      create: { name: "health-probe", lastSuccessAt: new Date(now) },
      update: { lastSuccessAt: new Date(now) },
    });
  } catch {
    ok = false;
  }
  g.__healthProbe = { at: now, ok };
  return ok;
}
