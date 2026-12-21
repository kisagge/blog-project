import "server-only";
import { fromMarkdown } from "mdast-util-from-markdown";
import { prisma } from "@/lib/prisma";
import { UPLOAD_URL_RE } from "@/lib/upload";

// 회원 글 이미지는 그 회원이 이 사이트에 올린 파일만. 다른 사이트 이미지는 글을 여는 독자의 IP·기기 정보를 그
// 서버로 넘기고(회원 전용 글 독자 수집), 신고 검토가 끝난 뒤 그림만 바꿔치기할 수 있었다(텍스트 스냅샷은 같음).
// 관리자 글은 대상이 아니다.
export const MEMBER_IMAGE_ERROR =
  "글에는 직접 올린 이미지만 넣을 수 있습니다. '이미지 첨부'로 올려 주세요(다른 사이트 이미지는 링크로 넣을 수 있어요).";

type Node = {
  type: string;
  url?: string;
  identifier?: string;
  children?: Node[];
};

// 본문의 이미지 주소(인라인 ![](url)·참조식 ![][ref] + [ref]: url). 코드 블록·인라인 코드 안은 이미지가 아니다 —
// 그래서 정규식이 아니라 렌더러와 같은 마크다운 파서로 읽는다.
export function imageUrls(markdown: string): string[] {
  const tree = fromMarkdown(markdown) as Node;
  const defs = new Map<string, string>();
  const images: Node[] = [];
  const walk = (n: Node) => {
    if (n.type === "definition" && n.identifier && n.url)
      defs.set(n.identifier, n.url);
    if (n.type === "image" || n.type === "imageReference") images.push(n);
    n.children?.forEach(walk);
  };
  walk(tree);
  return images.flatMap((n) => {
    const url = n.type === "image" ? n.url : defs.get(n.identifier ?? "");
    return url ? [url] : [];
  });
}

// 회원 글 본문 검사: 모든 이미지가 이 회원이 글 이미지로 올린 것(Upload.ownerId·kind)이면 null, 아니면 안내 문구.
export async function checkMemberImages(
  userId: string,
  markdown: string,
): Promise<string | null> {
  const names = new Set<string>();
  for (const url of imageUrls(markdown)) {
    const name = UPLOAD_URL_RE.exec(url)?.[1];
    if (!name) return MEMBER_IMAGE_ERROR; // 다른 사이트·프로토콜 상대 주소 등
    names.add(name);
  }
  if (names.size === 0) return null;
  const owned = await prisma.upload.count({
    // 글 이미지로 올린 것만(kind "post") — 아바타 파일은 아바타를 바꾸면 지워져 글 속 그림이 깨진다.
    where: { name: { in: [...names] }, ownerId: userId, kind: "post" },
  });
  return owned === names.size ? null : MEMBER_IMAGE_ERROR;
}
