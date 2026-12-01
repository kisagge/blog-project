// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest";

// 옵션까지 캡처하는 인메모리 쿠키 저장소.
let store: Map<string, { value: string; options?: Record<string, unknown> }>;
let deleted: string[];
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => {
      const e = store.get(k);
      return e ? { value: e.value } : undefined;
    },
    set: (k: string, v: string, options?: Record<string, unknown>) =>
      store.set(k, { value: v, options }),
    delete: (k: string) => {
      deleted.push(k);
      store.delete(k);
    },
  }),
}));

import {
  createAdminSession,
  createMemberSession,
  deleteSession,
} from "@/lib/session";
import { decrypt } from "@/lib/jwt";
import { adminCredentialFingerprint } from "@/lib/admin-credential";

beforeEach(() => {
  store = new Map();
  deleted = [];
});

describe("session", () => {
  test("createMemberSession: session 쿠키 + 보안 옵션 + 복호화 페이로드", async () => {
    await createMemberSession("u1", "닉네임", 2);
    const entry = store.get("session");
    expect(entry).toBeDefined();
    expect(entry!.options).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
    });
    expect(await decrypt(entry!.value)).toMatchObject({
      role: "member",
      userId: "u1",
      nickname: "닉네임",
      sv: 2,
    });
  });

  test("createAdminSession: role admin + 세션 버전 + 자격증명 지문", async () => {
    vi.stubEnv("ADMIN_PASSWORD", "correct-horse");
    await createAdminSession(3);
    expect(await decrypt(store.get("session")!.value)).toMatchObject({
      role: "admin",
      sv: 3,
      kf: adminCredentialFingerprint(process.env),
    });
    vi.unstubAllEnvs();
  });

  test("deleteSession: session 쿠키 삭제", async () => {
    await createAdminSession(0);
    await deleteSession();
    expect(deleted).toContain("session");
    expect(store.has("session")).toBe(false);
  });
});
