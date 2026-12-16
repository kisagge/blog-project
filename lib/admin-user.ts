import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import {
  NICKNAME_TAKEN_MESSAGE,
  nicknameKey,
  normalizeNickname,
} from "@/lib/nickname";
import { isUniqueViolation } from "@/lib/prisma-errors";
import type { ValueResult } from "@/lib/result";

// 관리자 작성·알림용 예약 User(싱글톤). 관리자는 env 비밀번호로 로그인하고 DB 행이 따로 없으므로,
// 관리자가 쓴 댓글·받는 알림이 가리킬 User 행을 이메일 고정으로 하나 둔다. 로그인 불가 해시("-").
export const ADMIN_EMAIL = "admin@byjang.local";
// 예약 도메인 — 회원 가입에서 거부(예약 계정을 먼저 선점해 관리자 신원을 가로채지 못하게).
export const RESERVED_EMAIL_DOMAIN = "@byjang.local";
const ADMIN_DEFAULT_NICKNAME = "관리자";

// 시스템 계정 고정 속성. 로그인 불가 해시("-" — salt:hash 형식이 아니라 어떤 비밀번호로도 불일치).
const SYSTEM_ACCOUNT = {
  passwordHash: "-",
  role: "admin",
  status: "approved",
} as const;

const adminCreate = (nickname = ADMIN_DEFAULT_NICKNAME) => ({
  email: ADMIN_EMAIL,
  nickname,
  nicknameKey: nicknameKey(nickname), // 회원이 같은(변형) 닉네임을 갖지 못하게 — 유일 인덱스
  ...SYSTEM_ACCOUNT,
});

// 없으면 만들고(멱등) 행을 돌려준다. 이미 같은 이메일 행이 있으면 시스템 계정 속성으로 덮어써
// 누군가 그 이메일을 먼저 차지했더라도 그 비밀번호로는 로그인할 수 없게 한다(가입 차단과 이중 방어).
export async function ensureAdminUser() {
  return prisma.user.upsert({
    where: { email: ADMIN_EMAIL },
    update: SYSTEM_ACCOUNT,
    create: adminCreate(),
  });
}

// 읽기 경로(글 상세의 작성 주체·알림 받는 사람)용: 조회만 하고 행이 없을 때만 만든다. 예전엔 관리자가 글을
// 볼 때마다 upsert(쓰기)라 단일 연결 SQLite에서 다른 쓰기와 줄을 섰다. 시스템 계정 속성 덮어쓰기(보안)는
// 로그인 시점(ensureAdminUser)으로 충분하다.
export const getAdminUser = cache(async () => {
  const u = await prisma.user.findUnique({
    where: { email: ADMIN_EMAIL },
    select: { id: true, nickname: true },
  });
  return u ?? ensureAdminUser();
});

// 관리자 세션 버전(시스템 계정 행). 행이 없으면 0 — 토큰의 sv와 비교한다.
export async function getAdminSessionVersion(): Promise<number> {
  const u = await prisma.user.findUnique({
    where: { email: ADMIN_EMAIL },
    select: { sessionVersion: true },
  });
  return u?.sessionVersion ?? 0;
}

// "모든 기기에서 로그아웃": 버전 +1로 기존 관리자 토큰을 모두 무효화하고 새 버전을 돌려준다.
export async function bumpAdminSessionVersion(): Promise<number> {
  await ensureAdminUser();
  const u = await prisma.user.update({
    where: { email: ADMIN_EMAIL },
    data: { sessionVersion: { increment: 1 } },
    select: { sessionVersion: true },
  });
  return u.sessionVersion;
}

// TOTP 스텝 사용 처리: 기록된 스텝보다 클 때만 갱신(조건부 update 한 번 — 동시 요청도 하나만 성공).
// 같은 코드를 다시 쓰거나(엿본 코드를 30~90초 안에 재사용) 더 이전 코드를 내면 false.
export async function consumeTotpStep(step: number): Promise<boolean> {
  const { count } = await prisma.user.updateMany({
    where: { email: ADMIN_EMAIL, totpLastStep: { lt: step } },
    data: { totpLastStep: step },
  });
  return count === 1;
}

// 이미 있을 때만 id(없으면 null — 조회만, 만들지 않음).
export async function findAdminUserId(): Promise<string | null> {
  const u = await prisma.user.findUnique({
    where: { email: ADMIN_EMAIL },
    select: { id: true },
  });
  return u?.id ?? null;
}

export async function getAdminNickname() {
  const u = await prisma.user.findUnique({
    where: { email: ADMIN_EMAIL },
    select: { nickname: true },
  });
  return u?.nickname ?? ADMIN_DEFAULT_NICKNAME;
}

// 관리자 닉네임 변경. 회원과 같은 기준(lib/nickname)으로 정규화하고, 회원이 이미 쓰는 닉네임(변형 포함)이면 거부 —
// 관리자 댓글이 그 회원 이름으로 보이거나, 저장이 유일 인덱스에 걸려 실패하지 않게. 빈 값은 기본값.
export async function setAdminNickname(
  nickname: string,
): Promise<ValueResult<string>> {
  const name = normalizeNickname(nickname) || ADMIN_DEFAULT_NICKNAME;
  const key = nicknameKey(name);
  const taken = await prisma.user.findFirst({
    where: { nicknameKey: key, email: { not: ADMIN_EMAIL } },
    select: { id: true },
  });
  if (taken) return { ok: false, error: NICKNAME_TAKEN_MESSAGE };
  try {
    await prisma.user.upsert({
      where: { email: ADMIN_EMAIL },
      update: { nickname: name, nicknameKey: key },
      create: adminCreate(name),
    });
  } catch (e) {
    if (isUniqueViolation(e, "nicknameKey"))
      return { ok: false, error: NICKNAME_TAKEN_MESSAGE };
    throw e;
  }
  return { ok: true, value: name };
}

// 관리자 글 댓글 알림 수신 여부(관리자 설정 화면). 행이 없으면 기본값(켜짐).
export async function getAdminNotifyOnComment(): Promise<boolean> {
  const u = await prisma.user.findUnique({
    where: { email: ADMIN_EMAIL },
    select: { notifyOnComment: true },
  });
  return u?.notifyOnComment ?? true;
}
