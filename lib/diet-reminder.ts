import "server-only";
import { prisma } from "@/lib/prisma";
import { kstDayOf, kstHour } from "@/lib/kst";
import { getAdminUser } from "@/lib/admin-user";
import { sendToUser } from "@/lib/push";
import { startBackgroundTask } from "@/lib/background-task";

// 식단·체중 기록 알림(관리자 개인용 웹 푸시): 정한 시각(KST 시)이 지났는데 오늘 기록이 없으면 하루 한 번.
// 받으려면 이 기기에서 푸시를 켜 둬야 한다(관리자 설정·식단 화면의 알림 켜기).

export const REMINDER_KINDS = ["weight", "meals"] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];
export type Reminder = { enabled: boolean; hour: number };

const DEFAULT_HOUR: Record<ReminderKind, number> = { weight: 9, meals: 21 };

const PAYLOAD: Record<ReminderKind, { title: string; body: string }> = {
  weight: {
    title: "체중 기록 알림",
    body: "오늘 체중을 아직 적지 않았어요. 눌러서 바로 적기",
  },
  meals: {
    title: "식단 기록 알림",
    body: "오늘 먹은 음식을 아직 적지 않았어요. 눌러서 바로 적기",
  },
};

export async function getReminders(): Promise<Record<ReminderKind, Reminder>> {
  const rows = await prisma.dietReminder.findMany();
  const of = (kind: ReminderKind): Reminder => {
    const r = rows.find((x) => x.kind === kind);
    return r
      ? { enabled: r.enabled, hour: r.hour }
      : { enabled: false, hour: DEFAULT_HOUR[kind] };
  };
  return { weight: of("weight"), meals: of("meals") };
}

export async function setReminder(
  kind: ReminderKind,
  enabled: boolean,
  hour: number,
) {
  await prisma.dietReminder.upsert({
    where: { kind },
    create: { kind, enabled, hour },
    update: { enabled, hour },
  });
}

// 보낼 알림을 보낸다(스케줄러가 몇 분마다). 보낸 개수.
// 보내기 전에 "오늘 보냄"을 조건부로 먼저 기록한다 — 두 번 돌아도(재시작 직후 등) 한 번만 가게.
export async function runDietReminders(
  now: Date = new Date(),
): Promise<number> {
  const rows = await prisma.dietReminder.findMany({ where: { enabled: true } });
  const today = kstDayOf(now);
  const hour = kstHour(now);
  let sent = 0;
  for (const r of rows) {
    const kind = r.kind as ReminderKind;
    if (!PAYLOAD[kind] || hour < r.hour || r.lastSentDay === today) continue;
    const logged =
      kind === "weight"
        ? await prisma.weightEntry.count({ where: { date: today } })
        : await prisma.mealEntry.count({ where: { date: today } });
    if (logged) continue;
    const { count } = await prisma.dietReminder.updateMany({
      where: {
        kind,
        OR: [{ lastSentDay: null }, { lastSentDay: { not: today } }],
      },
      data: { lastSentDay: today },
    });
    if (count !== 1) continue; // 다른 실행이 먼저 보냄
    const admin = await getAdminUser();
    await sendToUser(admin.id, {
      ...PAYLOAD[kind],
      url: `/diet/${today}`,
      tag: `diet-${kind}`,
    });
    sent++;
  }
  return sent;
}

const TASK = "diet-reminder";
// 5분마다 확인(켜진 알림이 없으면 조회 한 번으로 끝).
export function startDietReminderScheduler(
  intervalMs = 5 * 60_000,
  run: () => Promise<unknown> = runDietReminders,
): void {
  startBackgroundTask(TASK, run, { firstDelayMs: 60_000, intervalMs });
}
