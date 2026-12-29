import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupTestDb } from "@/lib/test-db";

type Users = typeof import("@/lib/users");
let m: Users;
let cleanup: () => Promise<void>;

beforeAll(async () => {
  const db = await setupTestDb();
  cleanup = db.cleanup;
  m = await import("@/lib/users");
});
afterAll(async () => {
  await cleanup();
});

describe("users", () => {
  test("가입은 pending 회원을 만든다", async () => {
    const r = await m.createPendingUser({
      email: "A@x.com",
      nickname: "에이",
      password: "password1",
    });
    expect(r.ok).toBe(true);
    const u = await m.findUserByEmail("a@x.com"); // 소문자 정규화 확인
    expect(u?.status).toBe("pending");
  });
  test("신청 중(pending) 이메일 재신청은 '신청 중' 안내", async () => {
    const r = await m.createPendingUser({
      email: "a@x.com",
      nickname: "또",
      password: "password1",
    });
    expect(r).toEqual({
      ok: false,
      error: "이미 회원가입 신청 중입니다. 관리자 승인을 기다려 주세요.",
    });
  });
  test("미승인 회원은 로그인 차단 — 이메일 인증 전이면 인증 안내, 인증했으면 승인 대기 안내", async () => {
    const u = await m.findUserByEmail("a@x.com");
    const { prisma } = await import("@/lib/prisma");
    await prisma.user.update({
      where: { id: u!.id },
      data: { emailVerifiedAt: null },
    });
    expect(await m.authenticateMember("a@x.com", "password1")).toEqual({
      ok: false,
      error: m.UNVERIFIED_SIGNIN_MESSAGE,
    });
    await prisma.user.update({
      where: { id: u!.id },
      data: { emailVerifiedAt: new Date() },
    });
    expect(await m.authenticateMember("a@x.com", "password1")).toEqual({
      ok: false,
      error: "관리자 승인 대기 중입니다.",
    });
  });
  test("승인 후 올바른 비밀번호로 로그인 성공", async () => {
    const u = await m.findUserByEmail("a@x.com");
    await m.approveUser(u!.id);
    const r = await m.authenticateMember("a@x.com", "password1");
    expect(r.ok).toBe(true);
  });
  test("틀린 비밀번호는 일반 메시지로 실패", async () => {
    const r = await m.authenticateMember("a@x.com", "nope");
    expect(r).toEqual({
      ok: false,
      error: "이메일 또는 비밀번호가 올바르지 않습니다.",
    });
  });

  test("countUsersByStatus: 승인 1, 대기 0 (앞 테스트에서 승인됨)", async () => {
    expect(await m.countUsersByStatus("approved")).toBe(1);
    expect(await m.countUsersByStatus("pending")).toBe(0);
  });

  test("listUsersPage: 상태별 페이지네이션 (승인 25명, size20)", async () => {
    for (let i = 0; i < 25; i++) {
      await m.createPendingUser({
        email: `p${i}@x.com`,
        nickname: `n${i}`,
        password: "password1",
      });
      const u = await m.findUserByEmail(`p${i}@x.com`);
      await m.approveUser(u!.id);
    }
    const p1 = await m.listUsersPage("approved", 1, 20);
    expect(p1.items).toHaveLength(20);
    expect(p1.total).toBe(26); // 기존 a@x.com 1명 + 25명
    const p2 = await m.listUsersPage("approved", 2, 20);
    expect(p2.items).toHaveLength(6);
  });

  test("예약 admin User는 회원 목록/카운트에서 제외", async () => {
    const { ensureAdminUser } = await import("@/lib/admin-user");
    await ensureAdminUser();
    const before = await m.countUsersByStatus("approved");
    const list = await m.listUsersByStatus("approved");
    expect(list.some((u) => u.email === "admin@byjang.local")).toBe(false);
    expect(before).toBe(list.length);
  });

  test("승인된 이메일 재신청은 '이미 가입' 안내", async () => {
    const r = await m.createPendingUser({
      email: "a@x.com", // 앞 테스트에서 승인됨
      nickname: "또또",
      password: "password1",
    });
    expect(r).toEqual({ ok: false, error: "이미 가입된 이메일입니다." });
  });

  test("거절은 행을 남기고 사유를 기록 (목록에서는 제외)", async () => {
    await m.createPendingUser({
      email: "rej@x.com",
      nickname: "거절자",
      password: "password1",
    });
    const u = await m.findUserByEmail("rej@x.com");
    await m.rejectUser(u!.id, "  부적절한 닉네임  ");
    const after = await m.findUserByEmail("rej@x.com");
    expect(after?.status).toBe("rejected");
    expect(after?.rejectionReason).toBe("부적절한 닉네임"); // trim됨
    expect(after?.rejectedAt).toBeInstanceOf(Date);
    // rejected는 pending/approved 목록 어디에도 안 보임
    const pending = await m.listUsersByStatus("pending");
    expect(pending.some((x) => x.email === "rej@x.com")).toBe(false);
  });

  test("거절된 회원 로그인: '승인 대기'가 아니라 거절 안내(사유는 비노출) + 재신청 가능", async () => {
    expect(await m.authenticateMember("rej@x.com", "password1")).toEqual({
      ok: false,
      error: m.REJECTED_SIGNIN_MESSAGE,
    });
    expect(m.REJECTED_SIGNIN_MESSAGE).not.toContain("부적절한 닉네임");
    // 비밀번호가 틀리면 상태를 드러내지 않음
    expect(await m.authenticateMember("rej@x.com", "wrong-pass")).toEqual({
      ok: false,
      error: "이메일 또는 비밀번호가 올바르지 않습니다.",
    });
  });

  test("거절된 이메일 재신청은 같은 행을 pending으로 되돌리고 이전 사유 보존", async () => {
    const r = await m.createPendingUser({
      email: "rej@x.com",
      nickname: "다시신청",
      password: "password2",
    });
    expect(r.ok).toBe(true);
    const u = await m.findUserByEmail("rej@x.com");
    expect(u?.status).toBe("pending");
    expect(u?.nickname).toBe("다시신청"); // 새 입력값으로 갱신
    expect(u?.rejectionReason).toBe("부적절한 닉네임"); // 과거 사유 보존
    // 대기 목록에 이전 거절 사유가 함께 노출
    const pending = await m.listUsersByStatus("pending");
    const entry = pending.find((x) => x.email === "rej@x.com");
    expect(entry?.rejectionReason).toBe("부적절한 닉네임");
  });

  test("재신청 건 승인 시 거절 이력 정리", async () => {
    const u = await m.findUserByEmail("rej@x.com");
    await m.approveUser(u!.id);
    const after = await m.findUserByEmail("rej@x.com");
    expect(after?.status).toBe("approved");
    expect(after?.rejectionReason).toBeNull();
    expect(after?.rejectedAt).toBeNull();
  });

  test("updateProfile은 닉네임 trim 저장·반환 + bio/avatar 저장(getMemberProfile 반영)", async () => {
    const u = await m.findUserByEmail("a@x.com");
    const result = await m.updateProfile(u!.id, {
      nickname: "  새닉네임  ",
      bio: "  안녕하세요  ",
      avatarUrl: "/uploads/abc-123.png?w=80&h=80",
    });
    expect(result.nickname).toBe("새닉네임");
    expect(result.replacedAvatarUrl).toBeNull(); // 이전 아바타 없음
    const prof = await m.getMemberProfile(u!.id);
    expect(prof?.nickname).toBe("새닉네임");
    expect(prof?.bio).toBe("안녕하세요");
    expect(prof?.avatarUrl).toBe("/uploads/abc-123.png?w=80&h=80");
  });

  test("updateProfile: 아바타 교체 시 이전 URL을 replacedAvatarUrl로 반환", async () => {
    const u = await m.findUserByEmail("a@x.com");
    const changed = await m.updateProfile(u!.id, {
      nickname: "새닉네임",
      bio: "안녕하세요",
      avatarUrl: "/uploads/def-456.webp",
    });
    expect(changed.replacedAvatarUrl).toBe("/uploads/abc-123.png?w=80&h=80");
    // 동일 값으로 다시 저장하면 교체 없음 → null
    const same = await m.updateProfile(u!.id, {
      nickname: "새닉네임",
      bio: "안녕하세요",
      avatarUrl: "/uploads/def-456.webp",
    });
    expect(same.replacedAvatarUrl).toBeNull();
  });

  test("updateProfile: bio/avatar 빈값이면 null로 저장(제거) + 이전 아바타 반환", async () => {
    const u = await m.findUserByEmail("a@x.com");
    const removed = await m.updateProfile(u!.id, {
      nickname: "새닉네임",
      bio: "   ",
      avatarUrl: "",
    });
    expect(removed.replacedAvatarUrl).toBe("/uploads/def-456.webp"); // 제거도 교체로 간주
    const prof = await m.getMemberProfile(u!.id);
    expect(prof?.bio).toBeNull();
    expect(prof?.avatarUrl).toBeNull();
  });

  test("isNicknameTaken: 다른 회원·관리자 닉네임은 taken, 본인·미사용은 아님", async () => {
    await m.createPendingUser({
      email: "nick-x@x.com",
      nickname: "중복닉",
      password: "password1",
    });
    const x = await m.findUserByEmail("nick-x@x.com");
    expect(await m.isNicknameTaken("중복닉")).toBe(true);
    expect(await m.isNicknameTaken("  중복닉  ")).toBe(true); // trim 비교
    expect(await m.isNicknameTaken("중복닉", x!.id)).toBe(false); // 본인 제외
    expect(await m.isNicknameTaken("관리자")).toBe(true); // 예약 관리자 기본 닉네임
    expect(await m.isNicknameTaken("아무도안쓰는닉")).toBe(false);
  });

  test("가입 시 중복 닉네임은 거부", async () => {
    const r = await m.createPendingUser({
      email: "nick-dup@x.com",
      nickname: "중복닉",
      password: "password1",
    });
    expect(r).toEqual({ ok: false, error: m.NICKNAME_TAKEN_MESSAGE });
  });

  test("차단/차단해제: status 전환 + 로그인 차단 + 목록 노출", async () => {
    await m.createPendingUser({
      email: "blk@x.com",
      nickname: "차단대상",
      password: "Aa1!aaaa",
    });
    const u = await m.findUserByEmail("blk@x.com");
    await m.approveUser(u!.id);

    // 차단 → blocked, 로그인 불가, 세션 버전 증가(기존 로그인 무효화)
    await m.blockUser(u!.id);
    const blocked = await m.findUserByEmail("blk@x.com");
    expect(blocked?.status).toBe("blocked");
    expect(blocked?.sessionVersion).toBe(u!.sessionVersion + 1);
    expect(await m.authenticateMember("blk@x.com", "Aa1!aaaa")).toEqual({
      ok: false,
      error: "이용이 제한된 계정입니다.",
    });
    // 차단 회원도 관리 목록(approved+blocked)에는 보임
    const listed = await m.listUsersPage(["approved", "blocked"], 1);
    expect(listed.items.find((x) => x.email === "blk@x.com")?.status).toBe(
      "blocked",
    );

    // 차단 해제 → approved 복구 + 로그인 가능
    await m.unblockUser(u!.id);
    expect((await m.findUserByEmail("blk@x.com"))?.status).toBe("approved");
    expect(await m.authenticateMember("blk@x.com", "Aa1!aaaa")).toEqual({
      ok: true,
      user: {
        id: u!.id,
        nickname: "차단대상",
        sessionVersion: u!.sessionVersion + 1,
      },
    });
  });

  test("차단된 이메일은 재가입으로 pending 복귀·비밀번호 덮어쓰기 불가", async () => {
    await m.createPendingUser({
      email: "reblk@x.com",
      nickname: "재가입차단",
      password: "Aa1!aaaa",
    });
    const u = await m.findUserByEmail("reblk@x.com");
    await m.approveUser(u!.id);
    await m.blockUser(u!.id);
    const r = await m.createPendingUser({
      email: "reblk@x.com",
      nickname: "다른닉",
      password: "Bb2@bbbb",
    });
    expect(r).toEqual({ ok: false, error: m.BLOCKED_SIGNUP_MESSAGE });
    const after = await m.findUserByEmail("reblk@x.com");
    expect(after?.status).toBe("blocked");
    expect(after?.passwordHash).toBe(u!.passwordHash);
    expect(after?.nickname).toBe("재가입차단");
  });

  test("getMemberProfile: 회원만 반환, admin·없는 id는 null", async () => {
    await m.createPendingUser({
      email: "prof@x.com",
      nickname: "프로필회원",
      password: "password1",
    });
    const u = await m.findUserByEmail("prof@x.com");
    const p = await m.getMemberProfile(u!.id);
    expect(p?.nickname).toBe("프로필회원");
    expect(p).toHaveProperty("createdAt");
    // 예약 admin(role admin)은 프로필 없음
    const { ensureAdminUser } = await import("@/lib/admin-user");
    const admin = await ensureAdminUser();
    expect(await m.getMemberProfile(admin.id)).toBeNull();
    // 없는 id
    expect(await m.getMemberProfile("nope")).toBeNull();
  });
});

describe("예약 관리자 계정 보호", () => {
  test("예약 도메인(@byjang.local) 이메일로는 가입 불가", async () => {
    const r = await m.createPendingUser({
      email: " Admin@ByJang.local ",
      nickname: "선점시도",
      password: "Aa1!aaaa",
    });
    expect(r).toEqual({ ok: false, error: m.RESERVED_EMAIL_MESSAGE });
    // 같은 이메일 행이 없거나(미생성), 있다면 시스템 계정 그대로(가입 입력이 덮어쓰지 않음).
    const row = await m.findUserByEmail("admin@byjang.local");
    if (row) {
      expect(row.passwordHash).toBe("-");
      expect(row.role).toBe("admin");
    }
  });

  test("role이 member가 아닌 행(예약 관리자)은 회원 로그인 불가 — 비밀번호가 맞아도 일반 오류", async () => {
    const prisma = (await import("@/lib/prisma")).prisma;
    const { hashPassword } = await import("@/lib/password");
    await prisma.user.create({
      data: {
        email: "sysrole@x.com",
        nickname: "역할검사",
        passwordHash: await hashPassword("Aa1!aaaa"),
        role: "admin",
        status: "approved",
      },
    });
    expect(await m.authenticateMember("sysrole@x.com", "Aa1!aaaa")).toEqual({
      ok: false,
      error: "이메일 또는 비밀번호가 올바르지 않습니다.",
    });
  });
});

describe("listUsersPage 검색", () => {
  test("닉네임·이메일 부분 일치(대소문자 무관), 빈 검색어는 전체", async () => {
    const prisma = (await import("@/lib/prisma")).prisma;
    await prisma.user.createMany({
      data: [
        {
          email: "Findme@x.com",
          nickname: "검색대상",
          passwordHash: "-",
          status: "approved",
        },
        {
          email: "other1@x.com",
          nickname: "다른사람",
          passwordHash: "-",
          status: "approved",
        },
      ],
    });
    const byNick = await m.listUsersPage(["approved"], 1, 20, "검색");
    expect(byNick.items.map((u) => u.nickname)).toEqual(["검색대상"]);
    expect(byNick.total).toBe(1);
    const byEmail = await m.listUsersPage(["approved"], 1, 20, "findme");
    expect(byEmail.items.map((u) => u.email)).toEqual([
      "findme@x.com".replace("findme", "Findme"),
    ]);
    const all = await m.listUsersPage(["approved"], 1, 20, "  ");
    expect(all.total).toBeGreaterThan(1);
  });
});

describe("changeMemberPassword", () => {
  test("현재 비밀번호가 맞으면 변경 + 세션 버전 +1(다른 기기 로그아웃), 새 세션용 닉네임·버전 반환", async () => {
    const prisma = (await import("@/lib/prisma")).prisma;
    const { hashPassword } = await import("@/lib/password");
    const u = await prisma.user.create({
      data: {
        email: "chpw@x.com",
        nickname: "비번바꿈",
        passwordHash: await hashPassword("Old1!aaaa"),
        status: "approved",
      },
    });
    const r = await m.changeMemberPassword(u.id, "Old1!aaaa", "New1!bbbb");
    expect(r).toEqual({
      ok: true,
      value: {
        nickname: "비번바꿈",
        sessionVersion: u.sessionVersion + 1,
        email: "chpw@x.com",
      },
    });
    expect(await m.verifyMemberPassword(u.id, "New1!bbbb")).toBe(true);
    expect(await m.verifyMemberPassword(u.id, "Old1!aaaa")).toBe(false);
  });

  test("현재 비밀번호가 틀리면 바꾸지 않음", async () => {
    const prisma = (await import("@/lib/prisma")).prisma;
    const { hashPassword } = await import("@/lib/password");
    const u = await prisma.user.create({
      data: {
        email: "chpw2@x.com",
        nickname: "비번유지",
        passwordHash: await hashPassword("Old1!aaaa"),
        status: "approved",
      },
    });
    expect(
      await m.changeMemberPassword(u.id, "Wrong1!aa", "New1!bbbb"),
    ).toEqual({
      ok: false,
      error: m.WRONG_CURRENT_PASSWORD,
    });
    expect(await m.verifyMemberPassword(u.id, "Old1!aaaa")).toBe(true);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(after.sessionVersion).toBe(u.sessionVersion);
  });
});

describe("가입 이메일 인증(verify: true)", () => {
  const input = (email: string, nickname: string) => ({
    email,
    nickname,
    password: "Pass1!aaaa",
  });

  test("새 신청은 미인증으로 만들고 인증 필요 표시", async () => {
    const r = await m.createPendingUser(input("v1@x.com", "인증신청1"), {
      verify: true,
    });
    expect(r).toEqual({
      ok: true,
      value: { needsVerification: true, signupNonce: expect.any(String) },
    });
    const prisma = (await import("@/lib/prisma")).prisma;
    const u = await prisma.user.findUniqueOrThrow({
      where: { email: "v1@x.com" },
    });
    expect(u.emailVerifiedAt).toBeNull();
  });

  test("미인증 신청 중인 이메일은 다시 신청하면 덮어씀(남의 이메일 선점 무력화 — 코드는 진짜 주인만 받음)", async () => {
    await m.createPendingUser(input("squat@x.com", "선점자"), { verify: true });
    const r = await m.createPendingUser(input("squat@x.com", "진짜주인"), {
      verify: true,
    });
    expect(r).toEqual({
      ok: true,
      value: { needsVerification: true, signupNonce: expect.any(String) },
    });
    const prisma = (await import("@/lib/prisma")).prisma;
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { email: "squat@x.com" } }))
        .nickname,
    ).toBe("진짜주인");
  });

  test("인증까지 마친 신청은 그대로 '신청 중' 안내", async () => {
    await m.createPendingUser(input("done@x.com", "인증끝"), { verify: true });
    const prisma = (await import("@/lib/prisma")).prisma;
    await prisma.user.update({
      where: { email: "done@x.com" },
      data: { emailVerifiedAt: new Date() },
    });
    expect(
      (
        await m.createPendingUser(input("done@x.com", "다른이"), {
          verify: true,
        })
      ).ok,
    ).toBe(false);
  });

  test("거절 후 재신청은 다시 인증 필요", async () => {
    const prisma = (await import("@/lib/prisma")).prisma;
    await prisma.user.create({
      data: {
        email: "rej-verify@x.com",
        nickname: "거절됨인증",
        passwordHash: "-",
        status: "rejected",
        emailVerifiedAt: new Date(),
      },
    });
    const r = await m.createPendingUser(input("rej-verify@x.com", "재신청"), {
      verify: true,
    });
    expect(r).toEqual({
      ok: true,
      value: { needsVerification: true, signupNonce: expect.any(String) },
    });
    expect(
      (
        await prisma.user.findUniqueOrThrow({
          where: { email: "rej-verify@x.com" },
        })
      ).emailVerifiedAt,
    ).toBeNull();
  });

  test("인증 끔(SMTP 미설정)이면 바로 인증된 신청", async () => {
    const r = await m.createPendingUser(input("nov@x.com", "인증없음"));
    expect(r).toEqual({ ok: true, value: { needsVerification: false } });
    const prisma = (await import("@/lib/prisma")).prisma;
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { email: "nov@x.com" } }))
        .emailVerifiedAt,
    ).not.toBeNull();
  });

  test("승인 대기 목록·개수는 인증한 신청만, 미인증은 승인 불가", async () => {
    const prisma = (await import("@/lib/prisma")).prisma;
    const unv = await prisma.user.create({
      data: {
        email: "unv@x.com",
        nickname: "미인증",
        passwordHash: "-",
        status: "pending",
      },
    });
    const pendingEmails = (await m.listUsersByStatus("pending")).map(
      (u) => u.email,
    );
    expect(pendingEmails).not.toContain("unv@x.com");
    const before = await m.countUsersByStatus("pending");
    expect(before).toBe((await m.listUsersByStatus("pending")).length);
    expect(await m.approveUser(unv.id)).toBe(false);
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: unv.id } })).status,
    ).toBe("pending");
  });
});

describe("닉네임 정규화·중복 방지", () => {
  const prisma = async () => (await import("@/lib/prisma")).prisma;
  const signup = (email: string, nickname: string) =>
    m.createPendingUser({ email, nickname, password: "Aa1!aaaa" });

  test("보이지 않는 문자·대소문자·전각·공백만 다른 닉네임은 같은 닉네임으로 거부", async () => {
    expect(await signup("norm-a@x.com", "Alice Kim")).toMatchObject({
      ok: true,
    });
    for (const v of [
      "alice kim",
      "ALICEKIM",
      "Ａｌｉｃｅ Ｋｉｍ",
      "Alice​ Kim",
      "Alice   Kim",
    ])
      expect(
        await signup(`norm-${v.length}-${v.charCodeAt(1)}@x.com`, v),
      ).toEqual({
        ok: false,
        error: m.NICKNAME_TAKEN_MESSAGE,
      });
  });

  test("가입 시 정규화된 모양으로 저장하고 비교 키를 함께 저장", async () => {
    await signup("norm-store@x.com", "  보​이는　　닉  ");
    const u = await m.findUserByEmail("norm-store@x.com");
    expect(u).toMatchObject({ nickname: "보이는 닉", nicknameKey: "보이는닉" });
  });

  test("관리자 닉네임을 흉내 낸 변형도 예약(공백·보이지 않는 문자·분해형 한글)", async () => {
    for (const v of ["관 리 자", "관리자​", "관리자".normalize("NFD")])
      expect(await m.isNicknameTaken(v)).toBe(true);
  });

  test("동시에 같은 닉네임으로 가입해도 하나만 성공(DB 유일 제약)", async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        signup(`race-${i}@x.com`, `동시닉${i % 2 ? "" : " "}`),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(
      results
        .filter((r) => !r.ok)
        .every((r) => !r.ok && r.error === m.NICKNAME_TAKEN_MESSAGE),
    ).toBe(true);
  });

  test("프로필 수정도 같은 기준 — 정규화해 저장하고 키 갱신, 동시 충돌은 중복 안내", async () => {
    const db = await prisma();
    const a = await db.user.create({
      data: {
        email: "prof-a@x.com",
        nickname: "프로필A",
        nicknameKey: "프로필a",
        passwordHash: "-",
        status: "approved",
      },
    });
    const r = await m.updateProfile(a.id, {
      nickname: " 새​ 이름 ",
      bio: "",
      avatarUrl: "",
    });
    expect(r.nickname).toBe("새 이름");
    expect(await db.user.findUnique({ where: { id: a.id } })).toMatchObject({
      nickname: "새 이름",
      nicknameKey: "새이름",
    });
    const b = await db.user.create({
      data: {
        email: "prof-b@x.com",
        nickname: "프로필B",
        nicknameKey: "프로필b",
        passwordHash: "-",
        status: "approved",
      },
    });
    // 검사를 통과한 뒤 다른 회원이 먼저 가져간 경우(경합) — 저장 단계에서 막힘
    await expect(
      m.updateProfile(b.id, { nickname: "새이름", bio: "", avatarUrl: "" }),
    ).rejects.toThrow(m.NicknameTakenError);
  });

  test("탈퇴하면 비교 키를 비워 그 닉네임을 다른 회원이 쓸 수 있음", async () => {
    const db = await prisma();
    await signup("leave@x.com", "떠나는닉");
    const u = await m.findUserByEmail("leave@x.com");
    const { withdrawMember } = await import("@/lib/withdrawal");
    await withdrawMember(u!.id, { deletePosts: false });
    expect(
      (await db.user.findUnique({ where: { id: u!.id } }))?.nicknameKey,
    ).toBeNull();
    expect(await m.isNicknameTaken("떠나는닉")).toBe(false);
  });
});

describe("관리자 닉네임", () => {
  test("회원이 쓰는 닉네임(변형 포함)으로는 바꿀 수 없고, 바꾸면 정규화해 저장", async () => {
    await m.createPendingUser({
      email: "member-nick@x.com",
      nickname: "운영자",
      password: "Aa1!aaaa",
    });
    const admin = await import("@/lib/admin-user");
    expect(await admin.setAdminNickname("운 영 자")).toEqual({
      ok: false,
      error: m.NICKNAME_TAKEN_MESSAGE,
    });
    expect(await admin.setAdminNickname("  블로그​ 주인 ")).toEqual({
      ok: true,
      value: "블로그 주인",
    });
    expect(await admin.getAdminNickname()).toBe("블로그 주인");
    // 바뀐 관리자 닉네임은 회원이 가질 수 없음(변형 포함)
    expect(await m.isNicknameTaken("블로그주인")).toBe(true);
    // 빈 값은 기본값
    expect(await admin.setAdminNickname(" ​ ")).toEqual({
      ok: true,
      value: "관리자",
    });
  });
});

describe("거절된 신청 되돌리기", () => {
  test("거절 → 대기로(사유는 남겨 관리자가 참고), 거절 상태가 아니면 아무것도 안 함", async () => {
    const prisma = (await import("@/lib/prisma")).prisma;
    const u = await prisma.user.create({
      data: {
        email: "undo-reject@x.com",
        nickname: "되돌릴신청",
        passwordHash: "-",
        status: "pending",
        emailVerifiedAt: new Date(),
      },
    });
    await m.rejectUser(u.id, "닉네임 부적절");
    const rejected = await m.listUsersByStatus("rejected");
    const row = rejected.find((r) => r.id === u.id);
    expect(row?.rejectionReason).toBe("닉네임 부적절");
    expect(row?.rejectedAt).toBeInstanceOf(Date);
    expect(await m.restoreRejectedUser(u.id)).toBe(true);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect([after.status, after.rejectionReason]).toEqual([
      "pending",
      "닉네임 부적절",
    ]);
    expect(await m.restoreRejectedUser(u.id)).toBe(false); // 이미 대기
  });

  test("목록 개수 제한: take개까지 최신순(거절 신청은 지워지지 않고 쌓여 전부 그리지 않게)", async () => {
    const prisma = (await import("@/lib/prisma")).prisma;
    for (let i = 0; i < 3; i++)
      await prisma.user.create({
        data: {
          email: `cap-reject-${i}@x.com`,
          nickname: `제한거절${i}`,
          passwordHash: "-",
          status: "rejected",
          createdAt: new Date(Date.UTC(2030, 0, 1 + i)),
        },
      });
    const two = await m.listUsersByStatus("rejected", 2);
    expect(two.map((r) => r.nickname)).toEqual(["제한거절2", "제한거절1"]);
  });

  test("거절 목록은 거절한 순(최근 거절이 위) — 오래전 가입자를 방금 거절해도 목록 밖으로 밀리지 않게", async () => {
    const prisma = (await import("@/lib/prisma")).prisma;
    await prisma.user.create({
      data: {
        email: "old-signup@x.com",
        nickname: "옛가입방금거절",
        passwordHash: "-",
        status: "rejected",
        createdAt: new Date(Date.UTC(2020, 0, 1)),
        rejectedAt: new Date(Date.UTC(2031, 0, 1)),
      },
    });
    const [first] = await m.listUsersByStatus("rejected", 1);
    expect(first.nickname).toBe("옛가입방금거절");
  });
});

describe("관리자 상태 전환은 지금 상태가 맞을 때만", () => {
  const mk = (email: string, status: string, role = "member") =>
    (async () => {
      const prisma = (await import("@/lib/prisma")).prisma;
      return prisma.user.create({
        data: {
          email,
          nickname: email.split("@")[0],
          passwordHash: "-",
          status,
          role,
          emailVerifiedAt: new Date(),
        },
      });
    })();
  const statusOf = async (id: string) =>
    (
      await (
        await import("@/lib/prisma")
      ).prisma.user.findUniqueOrThrow({ where: { id } })
    ).status;

  test("탈퇴한 계정은 차단 해제로 되살아나지 않고, 승인 회원은 거절되지 않으며, 차단 회원은 다시 차단되지 않는다", async () => {
    const gone = await mk("gone@x.com", "withdrawn", "withdrawn");
    expect(await m.unblockUser(gone.id)).toBe(false);
    expect(await statusOf(gone.id)).toBe("withdrawn");
    const ok = await mk("already-ok@x.com", "approved");
    expect(await m.rejectUser(ok.id, "오래된 탭")).toBe(false);
    expect(await statusOf(ok.id)).toBe("approved");
    const blocked = await mk("already-blocked@x.com", "blocked");
    expect(await m.blockUser(blocked.id)).toBe(false);
  });

  test("맞는 상태면 바뀌고 true — 거절은 세션 버전도 올린다", async () => {
    const p = await mk("to-reject@x.com", "pending");
    expect(await m.rejectUser(p.id, "사유")).toBe(true);
    const prisma = (await import("@/lib/prisma")).prisma;
    const after = await prisma.user.findUniqueOrThrow({ where: { id: p.id } });
    expect([after.status, after.sessionVersion]).toEqual([
      "rejected",
      p.sessionVersion + 1,
    ]);
    const a = await mk("to-block@x.com", "approved");
    expect(await m.blockUser(a.id)).toBe(true);
    expect(await m.unblockUser(a.id)).toBe(true);
    expect(await statusOf(a.id)).toBe("approved");
  });
});

describe("인증 전 가입자 안내", () => {
  test("다시 신청하면 코드를 새로 보낸다는 안내(막다른 '승인 대기' 대신)", async () => {
    expect(m.UNVERIFIED_SIGNIN_MESSAGE).toContain("이메일 인증");
    expect(m.UNVERIFIED_SIGNIN_MESSAGE).toContain("다시 가입 신청");
  });
});
