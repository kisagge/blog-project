// 알림 하나 읽음(알림 화면에서 그 알림을 누를 때 — 페이지가 넘어가도 끊기지 않게 keepalive fetch로 부른다).
import { beforeEach, describe, expect, test, vi } from "vitest";

const st = vi.hoisted(() => ({ recipient: "u1" as string | null }));
vi.mock("@/lib/notifications", () => ({
  notificationRecipientId: vi.fn(async () => st.recipient),
  markNotificationRead: vi.fn(async () => true),
}));

import { POST } from "@/app/api/notifications/read/route";
import { markNotificationRead } from "@/lib/notifications";

const req = (body: string) =>
  new Request("http://x/api/notifications/read", { method: "POST", body });

beforeEach(() => {
  st.recipient = "u1";
  vi.mocked(markNotificationRead).mockClear();
});

describe("알림 하나 읽음", () => {
  test("본인 알림 id로 읽음 처리(본인 확인은 markNotificationRead가 받는 사람 id로)", async () => {
    const res = await POST(req(JSON.stringify({ id: "n1" })));
    expect(res.status).toBe(204);
    expect(markNotificationRead).toHaveBeenCalledWith("u1", "n1");
  });

  test("로그인하지 않았으면 401, 형식이 이상하면 400(처리 안 함)", async () => {
    st.recipient = null;
    expect((await POST(req(JSON.stringify({ id: "n1" })))).status).toBe(401);
    st.recipient = "u1";
    for (const body of [
      "{",
      JSON.stringify({ id: "" }),
      JSON.stringify({ id: "x".repeat(100) }),
    ])
      expect((await POST(req(body))).status).toBe(400);
    expect(markNotificationRead).not.toHaveBeenCalled();
  });
});
