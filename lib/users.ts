import "server-only";
import { randomUUID } from "crypto";
import { cache } from "react";
import { uploadNameFromUrl } from "@/lib/save-image";
import { prisma } from "@/lib/prisma";
import { ADMIN_PAGE_SIZE, pageWindow } from "@/lib/pagination";
import { getAdminNickname, RESERVED_EMAIL_DOMAIN } from "@/lib/admin-user";
import { hashPassword, verifyPassword } from "@/lib/password";
import type { ValueResult } from "@/lib/result";
import { normalizeEmail } from "@/lib/email";
import { isEmailBlocked } from "@/lib/blocked-email";
import { WITHDRAWN_NICKNAME } from "@/lib/withdrawal";
import {
  NICKNAME_TAKEN_MESSAGE,
  NicknameTakenError,
  nicknameKey,
  normalizeNickname,
} from "@/lib/nickname";
import { isUniqueViolation } from "@/lib/prisma-errors";

export type UserStatus = "pending" | "approved" | "rejected" | "blocked";

export { NICKNAME_TAKEN_MESSAGE, NicknameTakenError };

// 프로필 초기화 임시 닉네임(lib/reports resetReportedProfile) — 정규화 키(소문자) 기준.
export const RESET_NICKNAME_RE = /^회원[0-9a-f]{8,}$/;

// 닉네임 중복(다른 회원 + 예약 관리자 닉네임, 행 미존재 시 기본값 포함). exceptUserId는 본인 제외.
// 비교는 정규화 키(lib/nickname)로 — 대소문자·전각·공백·보이지 않는 문자만 다른 닉네임도 같은 것으로 본다.
export async function isNicknameTaken(
  nickname: string,
  exceptUserId?: string,
): Promise<boolean> {
  const key = nicknameKey(nickname);
  // 관리자 닉네임·"탈퇴한 회원" 선점 방지(사칭). 관리자 행이 없을 때의 기본 닉네임까지 차단.
  if (key === nicknameKey(WITHDRAWN_NICKNAME)) return true;
  if (key === nicknameKey(await getAdminNickname())) return true;
  // 프로필 초기화의 임시 닉네임 형식("회원" + 16진수) — 미리 차지해 두면 관리자 초기화가 유일 제약으로 실패했다.
  // 초기화된 본인이 닉네임을 그대로 두고 다른 칸만 저장하는 건 허용.
  if (RESET_NICKNAME_RE.test(key)) {
    if (!exceptUserId) return true;
    const self = await prisma.user.findUnique({
      where: { id: exceptUserId },
      select: { nicknameKey: true },
    });
    return self?.nicknameKey !== key;
  }
  const found = await prisma.user.findFirst({
    where: {
      nicknameKey: key,
      ...(exceptUserId ? { id: { not: exceptUserId } } : {}),
    },
    select: { id: true },
  });
  return found !== null;
}

// 저장할 닉네임 필드(표시용 정규화 + 비교 키).
const nicknameData = (input: string) => ({
  nickname: normalizeNickname(input),
  nicknameKey: nicknameKey(input),
});

export const RESERVED_EMAIL_MESSAGE = "사용할 수 없는 이메일입니다.";

export const BLOCKED_SIGNUP_MESSAGE =
  "이 이메일로는 가입할 수 없습니다. 관리자에게 문의해 주세요.";

// 가입 신청. verify면(SMTP 설정 시) 미인증으로 만들고 인증 필요를 알린다 — 인증해야 승인 대기 목록에 오른다.
// 아직 인증하지 않은 신청 중인 이메일로 다시 신청하면 덮어쓴다: 남의 이메일로 신청을 선점해도 코드는
// 진짜 주인에게만 가므로 선점자는 인증할 수 없고, 주인은 막히지 않고 가입할 수 있다.
export async function createPendingUser(
  input: {
    email: string;
    nickname: string;
    password: string;
  },
  { verify = false }: { verify?: boolean } = {},
): Promise<ValueResult<{ needsVerification: boolean; signupNonce?: string }>> {
  const emailVerifiedAt = verify ? null : new Date();
  // 인증이 필요하면 이 신청의 번호 — 가입 쿠키에 담아, 코드 확인 때 같은 신청인지 본다(lib/email-verification).
  const signupNonce = verify ? randomUUID() : null;
  const email = normalizeEmail(input.email);
  // 관리자 예약 계정 도메인은 가입 불가(예약 계정 선점 방지).
  if (email.endsWith(RESERVED_EMAIL_DOMAIN))
    return { ok: false, error: RESERVED_EMAIL_MESSAGE };
  // 차단 상태로 탈퇴한 회원의 이메일(해시)은 재가입 불가 — 탈퇴로 차단을 피하지 못하게.
  if (await isEmailBlocked(email))
    return { ok: false, error: BLOCKED_SIGNUP_MESSAGE };
  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true, status: true, emailVerifiedAt: true },
  });
  if (existing) {
    // 인증 전 신청은 다시 신청하면 새 입력으로 덮어쓰고 다시 인증(선점 무력화).
    const unverifiedPending =
      verify && existing.status === "pending" && !existing.emailVerifiedAt;
    if (existing.status === "pending" && !unverifiedPending)
      return {
        ok: false,
        error: "이미 회원가입 신청 중입니다. 관리자 승인을 기다려 주세요.",
      };
    if (existing.status === "approved")
      return { ok: false, error: "이미 가입된 이메일입니다." };
    // 차단 회원이 재신청으로 pending에 복귀(차단 해제)하거나, 이메일만 아는 제3자가
    // 비밀번호를 덮어쓰지 못하게 거부. 재신청은 거절(rejected)된 경우에만 허용.
    if (existing.status === "blocked")
      return { ok: false, error: BLOCKED_SIGNUP_MESSAGE };
    if (await isNicknameTaken(input.nickname, existing.id))
      return { ok: false, error: NICKNAME_TAKEN_MESSAGE };
    // rejected → 재신청(또는 미인증 신청 덮어쓰기): 같은 행을 pending으로 되돌리고 새 입력값으로 갱신,
    // 인증은 다시. 신청 번호도 새로 — 이메일만 아는 제3자가 덮어쓴 신청은, 코드를 받는 진짜 주인이 자기
    // 쿠키(예전 번호)로 코드를 넣어도 인증되지 않는다(예전엔 인증돼 제3자의 비밀번호가 승인 대기에 올랐다).
    // 이전 rejectionReason/rejectedAt는 보존(관리자가 과거 거절 사유 참고).
    try {
      // 읽었을 때와 같은 상태일 때만 덮어쓴다 — 그사이 주인이 인증을 마쳤으면(확인 후 쓰기 경합) 0행.
      const { count } = await prisma.user.updateMany({
        where: {
          id: existing.id,
          status: existing.status,
          emailVerifiedAt: existing.emailVerifiedAt,
        },
        data: {
          ...nicknameData(input.nickname),
          passwordHash: await hashPassword(input.password),
          status: "pending",
          emailVerifiedAt,
          signupNonce,
        },
      });
      if (count === 0)
        return {
          ok: false,
          error: "이미 회원가입 신청 중입니다. 관리자 승인을 기다려 주세요.",
        };
    } catch (e) {
      if (isUniqueViolation(e, "nicknameKey"))
        return { ok: false, error: NICKNAME_TAKEN_MESSAGE };
      throw e;
    }
    // 덮어썼으면 예전 신청의 코드는 지운다 — 옛 코드로 인증할 수 없고, 다음 발급은 쿨다운 없이 새로.
    await prisma.emailVerificationCode.deleteMany({ where: { email } });
    return {
      ok: true,
      value: {
        needsVerification: verify,
        signupNonce: signupNonce ?? undefined,
      },
    };
  }
  if (await isNicknameTaken(input.nickname))
    return { ok: false, error: NICKNAME_TAKEN_MESSAGE };
  try {
    await prisma.user.create({
      data: {
        email,
        ...nicknameData(input.nickname),
        passwordHash: await hashPassword(input.password),
        emailVerifiedAt,
        signupNonce,
      },
    });
  } catch (e) {
    // 검사와 저장 사이에 같은 닉네임으로 먼저 가입(동시 신청) — DB 유일 제약이 막는다.
    if (isUniqueViolation(e, "nicknameKey"))
      return { ok: false, error: NICKNAME_TAKEN_MESSAGE };
    throw e;
  }
  return {
    ok: true,
    value: { needsVerification: verify, signupNonce: signupNonce ?? undefined },
  };
}

export async function findUserByEmail(email: string) {
  return prisma.user.findUnique({
    where: { email: normalizeEmail(email) },
  });
}

export type MemberProfile = {
  id: string;
  nickname: string;
  bio: string | null;
  avatarUrl: string | null;
  createdAt: Date;
  status: UserStatus;
};

// 공개 프로필용 단건. 회원(role:"member")만 — 예약 admin/없는 id는 null(→ 라우트 404).
async function getMemberProfileUncached(
  id: string,
): Promise<MemberProfile | null> {
  const u = await prisma.user.findFirst({
    where: { id, role: "member" },
    select: {
      id: true,
      nickname: true,
      bio: true,
      avatarUrl: true,
      createdAt: true,
      status: true,
    },
  });
  return u ? { ...u, status: u.status as UserStatus } : null;
}

export type AuthedMember = {
  id: string;
  nickname: string;
  sessionVersion: number;
};

// 거절된 신청의 로그인 안내. 거절 사유는 관리자 참고용이라 신청자에게 보이지 않는다(스키마 주석 정책).
// 같은 이메일 재신청은 허용(createPendingUser) — 다시 신청할 수 있음을 알려 막다른 길을 없앤다.
export const REJECTED_SIGNIN_MESSAGE =
  "가입 신청이 승인되지 않았습니다. 같은 이메일로 다시 신청할 수 있습니다.";

// 이메일 인증 전 신청의 로그인 안내. 예전엔 "승인 대기 중"이라 했지만 인증 전 신청은 승인할 수 없고 관리자
// 대기 목록에도 안 보여(approveUser·verifiedIfPending) 영원히 기다리게 됐다. 같은 이메일로 다시 신청하면
// 덮어쓰고 코드를 새로 보낸다(createPendingUser).
export const UNVERIFIED_SIGNIN_MESSAGE =
  "이메일 인증이 끝나지 않은 신청입니다. 같은 이메일로 다시 가입 신청하면 인증 코드를 새로 보내 드립니다.";

export async function authenticateMember(
  email: string,
  password: string,
): Promise<{ ok: true; user: AuthedMember } | { ok: false; error: string }> {
  const user = await findUserByEmail(email);
  const generic = "이메일 또는 비밀번호가 올바르지 않습니다.";
  if (!user) return { ok: false, error: generic };
  if (!(await verifyPassword(password, user.passwordHash)))
    return { ok: false, error: generic };
  // 회원 로그인은 회원 행만(예약 관리자 등 다른 역할은 존재를 드러내지 않고 일반 오류).
  if (user.role !== "member") return { ok: false, error: generic };
  if (user.status === "blocked")
    return { ok: false, error: "이용이 제한된 계정입니다." };
  if (user.status === "rejected")
    return { ok: false, error: REJECTED_SIGNIN_MESSAGE };
  if (user.status === "pending" && !user.emailVerifiedAt)
    return { ok: false, error: UNVERIFIED_SIGNIN_MESSAGE };
  if (user.status !== "approved")
    return { ok: false, error: "관리자 승인 대기 중입니다." };
  return {
    ok: true,
    user: {
      id: user.id,
      nickname: user.nickname,
      sessionVersion: user.sessionVersion,
    },
  };
}

// 회원 본인 프로필(닉네임·자기소개·아바타) 변경. bio·avatarUrl은 빈 문자열이면 null(미설정·제거).
// nickname(세션 갱신용)과 교체로 버려진 이전 아바타 URL(파일 정리용, 변경 없으면 null)을 반환.
export async function updateProfile(
  id: string,
  input: { nickname: string; bio: string; avatarUrl: string },
): Promise<{ nickname: string; replacedAvatarUrl: string | null }> {
  const nick = nicknameData(input.nickname);
  const bio = input.bio.trim();
  const avatarUrl = input.avatarUrl.trim() || null;
  const before = await prisma.user.findUnique({
    where: { id },
    select: { avatarUrl: true },
  });
  try {
    await prisma.user.update({
      where: { id },
      data: { ...nick, bio: bio || null, avatarUrl },
    });
  } catch (e) {
    // 검사 뒤 다른 회원이 먼저 가져감(경합) — 호출부가 닉네임 칸 오류로 안내.
    if (isUniqueViolation(e, "nicknameKey")) throw new NicknameTakenError();
    throw e;
  }
  const old = before?.avatarUrl ?? null;
  // 같은 파일을 쿼리(?w=&h=)만 달리해 다시 저장한 경우는 교체가 아님 — 쓰는 중인 파일을 지우지 않게 파일명으로 비교.
  const replacedAvatarUrl =
    old && uploadNameFromUrl(old) !== uploadNameFromUrl(avatarUrl ?? "")
      ? old
      : null;
  return { nickname: nick.nickname, replacedAvatarUrl };
}

// 승인: 이메일 인증을 마친 대기 신청만. 승인했으면 true(아니면 아무것도 바꾸지 않음).
export async function approveUser(id: string): Promise<boolean> {
  // 승인 시 과거 거절 이력 정리.
  const res = await prisma.user.updateMany({
    where: { id, status: "pending", emailVerifiedAt: { not: null } },
    data: { status: "approved", rejectionReason: null, rejectedAt: null },
  });
  return res.count === 1;
}

// 관리자 상태 전환은 지금 상태가 맞을 때만(조건부 한 문장, 바뀌었으면 true). 예전엔 조건 없이 덮어써, 오래 열어 둔 탭에서
// 누르면 탈퇴한 계정이 "차단 해제"로 approved가 되거나 이미 승인한 회원이 "거절"되기도 했다. 0행이면 호출부는 메일·기록 생략.

// 거절(대기 중인 신청만): 행을 삭제하지 않고 status=rejected로 두고 사유를 기록. 세션 버전도 올린다.
// 같은 이메일로 재신청하면 createPendingUser가 이 행을 pending으로 되돌린다.
export async function rejectUser(id: string, reason: string): Promise<boolean> {
  const { count } = await prisma.user.updateMany({
    where: { id, role: "member", status: "pending" },
    data: {
      status: "rejected",
      rejectionReason: reason.trim() || null,
      rejectedAt: new Date(),
      sessionVersion: { increment: 1 },
    },
  });
  return count === 1;
}

// 차단(승인 회원만): 영구 삭제 대신 status=blocked로 두어 로그인·활동을 막는다(되돌리기 가능, 콘텐츠 보존).
// 세션 버전을 올려 이미 로그인된 기기도 즉시 로그아웃(해제 후엔 다시 로그인해야 함).
export async function blockUser(id: string): Promise<boolean> {
  const { count } = await prisma.user.updateMany({
    where: { id, role: "member", status: "approved" },
    data: { status: "blocked", sessionVersion: { increment: 1 } },
  });
  return count === 1;
}

// 차단 해제(차단 회원만): 다시 approved로 복구.
export async function unblockUser(id: string): Promise<boolean> {
  const { count } = await prisma.user.updateMany({
    where: { id, role: "member", status: "blocked" },
    data: { status: "approved" },
  });
  return count === 1;
}

// role: "member"로 예약 admin 작성자(role admin)를 회원 목록/카운트에서 제외.
// rejectionReason: 재신청(rejected→pending)한 신청의 과거 거절 사유를 대기 목록에 표시.
// 승인 대기(pending)는 이메일 인증을 마친 신청만 — 미인증 신청은 관리자에게 보이지 않고 하루 뒤 정리된다.
const verifiedIfPending = (status: UserStatus | UserStatus[]) =>
  status === "pending" ? { emailVerifiedAt: { not: null } } : {};

// take: 최대 개수(거절 신청은 지워지지 않고 쌓이므로 그 목록은 최근 것만 — 생략하면 전부).
export async function listUsersByStatus(status: UserStatus, take?: number) {
  return prisma.user.findMany({
    where: { status, role: "member", ...verifiedIfPending(status) },
    // 거절 목록은 거절한 순 — 신청일 순이면 오래전 가입자를 방금 거절했을 때 최근 N건 밖으로 밀려 되돌릴 수 없었다
    orderBy:
      status === "rejected"
        ? [
            { rejectedAt: { sort: "desc", nulls: "last" } },
            { createdAt: "desc" },
          ]
        : { createdAt: "desc" },
    take,
    select: {
      id: true,
      email: true,
      nickname: true,
      createdAt: true,
      rejectionReason: true,
      rejectedAt: true,
    },
  });
}

// 거절된 신청을 다시 승인 대기로(관리자 실수 되돌리기). 거절 사유는 남겨 대기 목록에서 참고. 바꿨으면 true.
export async function restoreRejectedUser(id: string): Promise<boolean> {
  const { count } = await prisma.user.updateMany({
    where: { id, status: "rejected", role: "member" },
    data: { status: "pending" },
  });
  return count === 1;
}

// 관리자 대시보드용 카운트.
export async function countUsersByStatus(status: UserStatus | UserStatus[]) {
  return prisma.user.count({
    where: {
      status: Array.isArray(status) ? { in: status } : status,
      role: "member",
      ...verifiedIfPending(status),
    },
  });
}

// 관리자용: 상태별 페이지 단위(기본 20). 목록 + 전체 개수 반환.
// q: 닉네임·이메일 부분 일치 검색(대소문자 무관 — SQLite LIKE). 비우면 전체.
export async function listUsersPage(
  status: UserStatus | UserStatus[],
  page: number,
  pageSize = ADMIN_PAGE_SIZE,
  q = "",
) {
  const { skip, take } = pageWindow(page, pageSize);
  const term = q.trim();
  const where = {
    status: Array.isArray(status) ? { in: status } : status,
    role: "member" as const,
    ...(term && {
      OR: [{ nickname: { contains: term } }, { email: { contains: term } }],
    }),
  };
  const [items, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        email: true,
        nickname: true,
        status: true,
        createdAt: true,
      },
      skip,
      take,
    }),
    prisma.user.count({ where }),
  ]);
  return { items, total, pageSize: take };
}

// 로그인한 회원 본인의 비밀번호 재확인(탈퇴 등 되돌릴 수 없는 작업 전).
export async function verifyMemberPassword(
  userId: string,
  password: string,
): Promise<boolean> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { passwordHash: true, role: true },
  });
  if (!u || u.role !== "member") return false;
  return verifyPassword(password, u.passwordHash);
}

export const WRONG_CURRENT_PASSWORD = "현재 비밀번호가 올바르지 않습니다.";

// 로그인 상태 비밀번호 변경: 현재 비밀번호 확인 후 교체 + 세션 버전 +1(다른 기기 로그인 모두 종료).
// 호출부가 이 기기 세션을 새 버전으로 다시 발급하도록 닉네임·버전·이메일(변경 알림 메일)을 돌려준다.
export async function changeMemberPassword(
  userId: string,
  current: string,
  next: string,
): Promise<
  ValueResult<{ nickname: string; sessionVersion: number; email: string }>
> {
  if (!(await verifyMemberPassword(userId, current)))
    return { ok: false, error: WRONG_CURRENT_PASSWORD };
  const u = await prisma.user.update({
    where: { id: userId },
    data: {
      passwordHash: await hashPassword(next),
      sessionVersion: { increment: 1 },
    },
    select: { nickname: true, sessionVersion: true, email: true },
  });
  return { ok: true, value: u };
}

// 회원 "다른 모든 기기에서 로그아웃": 세션 버전 +1(기존 토큰 전부 무효). 새 버전·닉네임을 돌려줘 호출부가
// 이 기기의 세션을 다시 발급한다. 예전엔 회원 로그아웃이 쿠키만 지워, 공용 PC·유출된 브라우저에 남은
// 토큰을 끊으려면 비밀번호를 바꾸는 수밖에 없었다.
export async function bumpMemberSessionVersion(userId: string) {
  return prisma.user.update({
    where: { id: userId },
    data: { sessionVersion: { increment: 1 } },
    select: { nickname: true, sessionVersion: true },
  });
}

// 공개 프로필 조회 — 같은 요청 안(generateMetadata + 페이지 등)의 중복 조회를 1회로(React cache).
export const getMemberProfile = cache(getMemberProfileUncached);
