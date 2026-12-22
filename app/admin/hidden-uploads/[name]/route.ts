import { readFile } from "fs/promises";
import { getSession } from "@/lib/dal";
import { hiddenUploadPath, uploadPath } from "@/lib/save-image";

const MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

const notFound = () => new Response("Not found", { status: 404 });

// 신고로 가린 회원 글의 이미지 — 관리자만(가린 글 상세에서 검토). 공개 /uploads/는 nginx가 디스크에서 바로 내줘
// 쓸 수 없어 별도 주소. 관리자가 아니면 있다는 것도 알리지 않게 404. 캐시 금지(공유 캐시·브라우저에 남지 않게).
// 옮겨 두지 않은 파일(다른 공개 글에서도 쓰는 이미지)은 공개 폴더에서.
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ name: string }> },
) {
  if ((await getSession())?.role !== "admin") return notFound();
  const { name } = await params;
  if (!/^[a-f0-9-]+\.(jpg|jpeg|png|webp)$/i.test(name)) return notFound();
  let buf: Buffer;
  try {
    buf = await readFile(hiddenUploadPath(name));
  } catch {
    try {
      buf = await readFile(uploadPath(name));
    } catch {
      return notFound();
    }
  }
  const ext = name.split(".").pop()!.toLowerCase();
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": MIME[ext] ?? "application/octet-stream",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
