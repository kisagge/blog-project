import "server-only";
import { prisma } from "@/lib/prisma";

// 글의 옛 주소(slug) 기록·조회. 관리자가 게시된 글의 주소를 바꾸면 공유 링크·검색 결과·RSS 리더의 옛 링크가
// 404가 됐다 → 옛 주소를 남겨 글 상세 레이아웃이 새 주소로 영구 이동(308)한다.

type Db = Pick<typeof prisma, "feedSlugAlias">;

// 이 주소를 진짜 주소로 쓴다 — 같은 주소의 옛 주소 기록을 지움(되돌림·다른 글이 그 주소를 새로 씀).
export async function claimSlug(db: Db, slug: string): Promise<void> {
  await db.feedSlugAlias.deleteMany({ where: { slug } });
}

// 주소 변경 기록(글 저장 트랜잭션 안에서). 같으면 아무것도 하지 않는다.
export async function recordSlugChange(
  db: Db,
  feedId: string,
  from: string,
  to: string,
): Promise<void> {
  if (from === to) return;
  await claimSlug(db, to);
  await db.feedSlugAlias.upsert({
    where: { slug: from },
    create: { slug: from, feedId },
    update: { feedId },
  });
}

// 옛 주소 → 그 글의 지금 주소(없으면 null). 여러 번 바꿔도 글을 가리켜 항상 마지막 주소.
export async function resolveSlugAlias(slug: string): Promise<string | null> {
  const alias = await prisma.feedSlugAlias.findUnique({
    where: { slug },
    select: { feed: { select: { slug: true } } },
  });
  return alias?.feed.slug ?? null;
}
