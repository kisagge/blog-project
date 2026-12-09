import "server-only";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { nicknameKey, normalizeNickname } from "@/lib/nickname";
import { isUniqueViolation } from "@/lib/prisma-errors";

// 기존 회원의 닉네임 비교 키(User.nicknameKey) 채우기. 정규화는 SQL로 할 수 없어 마이그레이션 대신
// 앱 기동 시 한 번 돈다(키가 없는 행만 — 채운 뒤엔 할 일이 없음). 보이지 않는 문자가 섞였던 닉네임은 정리된 모양으로 바꾼다.
// 이미 서로 겹치는 회원(예: "Alice"와 "alice")은 먼저 가입한 쪽만 키를 갖고, 나머지는 그대로 두되
// 관리자 감사 로그에 한 번 남긴다(관리자가 닉네임 변경을 안내). 키가 없는 회원도 기존처럼 이용 가능.
export async function backfillNicknameKeys(): Promise<{
  filled: number;
  collisions: number;
}> {
  const rows = await prisma.user.findMany({
    where: { nicknameKey: null, role: { in: ["member", "admin"] } },
    select: { id: true, nickname: true },
    orderBy: { createdAt: "asc" }, // 먼저 가입한 회원이 키를 가진다
  });
  let filled = 0;
  let collisions = 0;
  for (const { id, nickname } of rows) {
    const display = normalizeNickname(nickname);
    const key = nicknameKey(display);
    if (!key) continue; // 보이는 글자가 없음 — 원래 모양 그대로(관리자가 정리)
    try {
      await prisma.user.update({
        where: { id },
        data: { nickname: display, nicknameKey: key },
      });
      filled++;
    } catch (e) {
      if (!isUniqueViolation(e, "nicknameKey")) throw e;
      collisions++;
      const logged = await prisma.auditLog.count({
        where: { action: "member.nickname-collision", targetId: id },
      });
      if (!logged)
        await logAudit({
          action: "member.nickname-collision",
          targetType: "member",
          targetId: id,
          summary: `닉네임 겹침: "${nickname}" — 먼저 가입한 회원과 같은 닉네임(대소문자·공백 등만 다름). 닉네임 변경 안내 필요`,
        });
    }
  }
  return { filled, collisions };
}
