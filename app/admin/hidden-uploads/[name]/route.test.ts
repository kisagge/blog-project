// @vitest-environment node
// 가린 글의 이미지를 관리자만 보는 주소(공개 /uploads/는 nginx가 디스크에서 바로 내줘서 쓸 수 없음).
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const getSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/dal", () => ({ getSession }));

let root: string;
let GET: typeof import("@/app/admin/hidden-uploads/[name]/route").GET;
const NAME = "00000000-0000-4000-9000-000000000001.png";

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "hidden-route-"));
  mkdirSync(join(root, "uploads"));
  mkdirSync(join(root, "uploads-hidden"));
  writeFileSync(join(root, "uploads-hidden", NAME), "secret");
  process.env.UPLOAD_DIR = join(root, "uploads");
  ({ GET } = await import("@/app/admin/hidden-uploads/[name]/route"));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const call = (name: string) =>
  GET(new Request(`http://x/admin/hidden-uploads/${name}`), {
    params: Promise.resolve({ name }),
  });

describe("관리자 전용 가린 이미지", () => {
  test("관리자가 아니면(비회원·회원) 404 — 있다는 것도 알리지 않음", async () => {
    getSession.mockResolvedValue(null);
    expect((await call(NAME)).status).toBe(404);
    getSession.mockResolvedValue({ role: "member", userId: "u" });
    expect((await call(NAME)).status).toBe(404);
  });

  test("관리자면 내용 + 캐시 금지(공유 캐시·브라우저에 남지 않게)", async () => {
    getSession.mockResolvedValue({ role: "admin" });
    const r = await call(NAME);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("secret");
    expect(r.headers.get("Content-Type")).toBe("image/png");
    expect(r.headers.get("Cache-Control")).toBe("private, no-store");
  });

  test("이름 형식이 틀리면(경로 이동 등) 404", async () => {
    getSession.mockResolvedValue({ role: "admin" });
    expect((await call("..%2Fetc%2Fpasswd")).status).toBe(404);
    expect((await call("../x.png")).status).toBe(404);
  });
});
