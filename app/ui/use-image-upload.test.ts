import { describe, expect, test, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

vi.mock("@/lib/resize-image", () => ({
  shrinkImage: vi.fn(
    async (_f: File) =>
      new File([new Uint8Array(300_000)], "photo.webp", { type: "image/webp" }),
  ),
}));

import { useImageUpload } from "@/app/ui/use-image-upload";
import { shrinkImage } from "@/lib/resize-image";

describe("useImageUpload — 업로드 전 축소", () => {
  test("5MB 넘는 원본도 줄인 뒤 한도 안이면 업로드, 축소 기준(maxEdge)은 호출부 지정", async () => {
    const upload = vi.fn(async () => ({ url: "/uploads/x.webp" }));
    const { result } = renderHook(() =>
      useImageUpload(upload, { maxEdge: 512 }),
    );
    const big = new File([new Uint8Array(8 * 1024 * 1024)], "a.jpg", {
      type: "image/jpeg",
    });
    let res;
    await act(async () => {
      res = await result.current.uploadFile(big);
    });
    expect(shrinkImage).toHaveBeenCalledWith(big, 512);
    expect(res).toEqual({ url: "/uploads/x.webp" });
    const sent = (upload.mock.calls[0] as unknown as [FormData])[0].get(
      "file",
    ) as File;
    expect(sent.type).toBe("image/webp");
  });
});
