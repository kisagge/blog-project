import { describe, expect, test, vi } from "vitest";

vi.mock("@/lib/site-config", () => ({ guardPublicAccess: vi.fn() }));

import CommunityLayout from "@/app/community/layout";
import { guardPublicAccess } from "@/lib/site-config";

describe("CommunityLayout", () => {
  test("점검 모드 가드를 먼저 실행(로딩 화면보다 앞에서 307)", async () => {
    await CommunityLayout({ children: null });
    expect(guardPublicAccess).toHaveBeenCalledOnce();
  });
});
