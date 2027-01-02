import "server-only";
import { prisma } from "@/lib/prisma";
import { DAY_MS, kstDayOf } from "@/lib/kst";

// 유입 경로(관리자 통계): 다른 사이트에서 들어온 그날 첫 방문을 출처 도메인·하루 단위로만 센다.
// 브라우저가 전체 주소 대신 도메인만 보내고(send-view), 서버는 그날 처음 온 방문일 때만 더한다(lib/views).
// 방문자·주소는 저장하지 않는다. 90일 보관(lib/retention).

// 도메인 꼴(라벨.라벨…, 마지막은 글자로 시작 — IP·localhost 제외)
const HOST_RE =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/;

// 소문자·앞뒤 공백·www. 떼기, 도메인 꼴이 아니면 null.
export function normalizeRefHost(
  host: string | null | undefined,
): string | null {
  const h = (host ?? "")
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
  return HOST_RE.test(h) ? h : null;
}

export async function recordReferrer(host: string, day: string) {
  await prisma.referrerDaily.upsert({
    where: { day_host: { day, host } },
    create: { day, host, visits: 1 },
    update: { visits: { increment: 1 } },
  });
}

// 기간(from~to, 양 끝 포함) 상위 출처 — 방문 수 많은 순, 같으면 도메인 이름 순.
export async function topReferrers(from: string, to: string, take = 10) {
  const rows = await prisma.referrerDaily.groupBy({
    by: ["host"],
    where: { day: { gte: from, lte: to } },
    _sum: { visits: true },
  });
  return rows
    .map((r) => ({ host: r.host, visits: r._sum.visits ?? 0 }))
    .sort((a, b) => b.visits - a.visits || a.host.localeCompare(b.host))
    .slice(0, take);
}

// 최근 days일(오늘 포함) 상위 출처 — 관리자 통계.
export function recentReferrers(days: number, take = 10) {
  const now = Date.now();
  return topReferrers(
    kstDayOf(new Date(now - (days - 1) * DAY_MS)),
    kstDayOf(new Date(now)),
    take,
  );
}
