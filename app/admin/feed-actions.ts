"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { verifySession } from "@/lib/dal";
import { clearPublicCaches } from "@/lib/public-cache";
import type { FormState } from "@/lib/form-state";
import {
  FeedFormSchema,
  feedFormToObject,
  fieldErrors,
} from "@/lib/validation";
import { parseTags, setFeedTags } from "@/lib/tags";
import { decideRelease, decideSchedule } from "@/lib/scheduled";
import { assignFeedSeries } from "@/lib/series";
import { logAudit } from "@/lib/audit";
import { swallow } from "@/lib/log";
import { isUniqueViolation } from "@/lib/prisma-errors";
import { closeReportsFor } from "@/lib/reports";
import { setFeedPinned } from "@/lib/feeds";
import { claimSlug, recordSlugChange } from "@/lib/feed-slugs";
import { announceSitePostsLater } from "@/lib/notifications";
import { bodyChanged } from "@/lib/feed-dates";
import { restoreRevision, snapshotRevision } from "@/lib/revisions";
import { isVisibility, type Visibility } from "@/lib/visibility";

// 관리자 글 액션: 작성·수정·즉시 발행·삭제·공개범위·이전 버전 복구.

// 감사 요약용: 글 제목(없으면 id 일부).
async function feedLabel(id: string): Promise<string> {
  const f = await prisma.feed.findUnique({
    where: { id },
    select: { title: true },
  });
  return f?.title ?? id.slice(0, 8);
}

export type FeedFormState = FormState;

const SAVE_FAILED = "저장 중 문제가 발생했어요. 잠시 후 다시 시도해 주세요.";

// slug 유일 제약 위반(P2002)만 "slug 중복"으로 안내 — 그 밖의 실패를 slug 탓으로 돌리면 재시도해도 원인을 알 수 없다.
const isSlugTaken = (e: unknown) => isUniqueViolation(e, "slug");

// 저장 실패 응답: slug 충돌은 칸 오류, 나머지는 원인을 로그에 남기고 일반 안내(입력 유지).
function saveFailed(e: unknown, values: Record<string, string>): FeedFormState {
  if (isSlugTaken(e))
    return { errors: { slug: ["이미 사용 중인 slug입니다."] }, values };
  swallow("admin:feed-save")(e);
  return { error: SAVE_FAILED, values };
}

function revalidateFeed() {
  revalidatePath("/feed", "layout"); // 목록 + 모든 상세
  revalidatePath("/series", "layout"); // 시리즈 목록·페이지(배정 변동 반영)
  revalidatePath("/admin");
  clearPublicCaches(); // RSS·sitemap·태그 글 수(메모리 캐시)도 바로 반영
}

export async function createFeed(
  _state: FeedFormState,
  formData: FormData,
): Promise<FeedFormState> {
  await verifySession();
  const values = feedFormToObject(formData);
  const parsed = FeedFormSchema.safeParse(values);
  if (!parsed.success) {
    return { errors: fieldErrors(parsed.error), values };
  }
  // 예약 발행은 생성 시에만. 미래면 draft+scheduledAt, 과거/무효면 폼 에러, 빈값이면 즉시.
  const { tags, seriesId, scheduledAt, ...feedData } = parsed.data;
  const sched = decideSchedule(scheduledAt);
  if (sched.kind === "error") {
    return { errors: { scheduledAt: [sched.message] }, values };
  }
  let createdId: string | undefined;
  try {
    const data =
      sched.kind === "scheduled"
        ? { ...feedData, status: "draft", scheduledAt: sched.at }
        : feedData;
    // 글·태그·시리즈를 한 트랜잭션으로 — 중간에 실패하면 글도 남지 않는다(예전엔 글만 남고 "slug 중복" 안내).
    createdId = await prisma.$transaction(async (tx) => {
      const feed = await tx.feed.create({ data });
      await claimSlug(tx, feed.slug); // 다른 글의 옛 주소였다면 이 글이 그 주소를 가진다
      await setFeedTags(feed.id, parseTags(tags ?? ""), tx);
      await assignFeedSeries(feed.id, seriesId || null, tx);
      return feed.id;
    });
  } catch (e) {
    return saveFailed(e, values);
  }
  await logAudit({
    action: "feed.create",
    targetType: "feed",
    targetId: createdId,
    summary:
      sched.kind === "scheduled"
        ? `글 예약 작성: ${parsed.data.title} (${parsed.data.scheduledAt})`
        : `글 작성: ${parsed.data.title}`,
  });
  announceSitePostsLater(); // 바로 게시했으면 회원에게 새 글 알림(한 번만)
  revalidateFeed();
  redirect("/admin");
}

// 수정 감사 요약에 덧붙일 발행 변경.
const RELEASE_NOTE: Record<
  "keep" | "schedule" | "draft" | "now",
  (raw?: string) => string
> = {
  keep: () => "",
  schedule: (raw) => ` (예약: ${raw})`,
  draft: () => " (예약 취소 — 초안 보관)",
  now: () => " (바로 게시)",
};

export async function updateFeed(
  id: string,
  _state: FeedFormState,
  formData: FormData,
): Promise<FeedFormState> {
  await verifySession();
  const values = feedFormToObject(formData);
  const parsed = FeedFormSchema.safeParse(values);
  if (!parsed.success) {
    return { errors: fieldErrors(parsed.error), values };
  }
  const { tags, seriesId, scheduledAt, ...feedData } = parsed.data;
  const prev = await prisma.feed.findUnique({
    where: { id },
    select: {
      status: true,
      slug: true, // 주소를 바꾸면 옛 주소를 남긴다
      title: true,
      content: true,
      summary: true,
      authorId: true,
    },
  });
  // 발행 선택(예약 변경·취소·바로 게시)은 아직 게시 전인 관리자 글에만. 상태는 폼이 아니라 DB 기준 —
  // 폼을 연 사이 예약 발행됐으면 무시된다. 회원 글은 예약 대상이 아니라 무시.
  const release =
    prev?.status === "draft" && prev.authorId === null
      ? decideRelease(
          String(formData.get("release") ?? "") || undefined,
          scheduledAt,
        )
      : ({ kind: "keep" } as const);
  if (release.kind === "error") {
    return { errors: { scheduledAt: [release.message] }, values };
  }
  const releaseData =
    release.kind === "schedule"
      ? { status: "draft", scheduledAt: release.at }
      : release.kind === "draft"
        ? { status: "draft", scheduledAt: null }
        : release.kind === "now"
          ? { status: "published", publishedAt: new Date(), scheduledAt: null }
          : {};
  try {
    // 제목·요약·본문이 실제로 바뀐 저장이면 바뀌기 직전 버전을 수정 이력으로 스냅샷(같은 트랜잭션 —
    // slug 중복 등으로 저장이 실패하면 이력도 남지 않음). 게시 글이면 수정 시각도 기록
    // (공개범위·태그만 바꾼 저장은 둘 다 제외).
    const changed = !!prev && bodyChanged(prev, feedData);
    const edited = changed && prev?.status === "published";
    await prisma.$transaction(async (tx) => {
      if (changed && prev) await snapshotRevision(tx, id, prev);
      await tx.feed.update({
        where: { id },
        data: {
          ...feedData,
          ...(edited && { editedAt: new Date() }),
          ...releaseData,
        },
      });
      // 주소를 바꿨으면 옛 주소를 남겨 옛 링크가 새 주소로 이동하게(공유·검색·RSS 링크 보존)
      if (prev) await recordSlugChange(tx, id, prev.slug, feedData.slug);
      // 태그·시리즈도 같은 트랜잭션 — 어느 단계가 실패해도 수정 전체가 취소된다.
      await setFeedTags(id, parseTags(tags ?? ""), tx);
      await assignFeedSeries(id, seriesId || null, tx);
    });
  } catch (e) {
    return saveFailed(e, values);
  }
  await logAudit({
    action: "feed.update",
    targetType: "feed",
    targetId: id,
    summary: `글 수정: ${parsed.data.title}${RELEASE_NOTE[release.kind](scheduledAt)}`,
  });
  announceSitePostsLater(); // 초안에서 게시했거나 공개 범위가 넓어졌으면 새 글 알림(이미 알린 글은 다시 안 감)
  revalidateFeed();
  redirect("/admin");
}

// 예약·초안 글을 지금 즉시 발행(관리자 목록). 관리자 초안(예약 여부 무관)만 전환.
export async function publishNowAction(formData: FormData) {
  await verifySession();
  const id = String(formData.get("id") ?? "");
  const res = await prisma.feed.updateMany({
    where: { id, authorId: null, status: "draft" },
    data: { status: "published", publishedAt: new Date(), scheduledAt: null },
  });
  if (res.count > 0) {
    await logAudit({
      action: "feed.publish",
      targetType: "feed",
      targetId: id,
      summary: `즉시 발행: ${await feedLabel(id)}`,
    });
    announceSitePostsLater();
    revalidateFeed();
  }
}

// 예약 취소(관리자 목록): 예약된 관리자 글을 발행하지 않는 초안으로. 다시 예약·게시는 수정 화면·목록에서.
export async function cancelScheduleAction(formData: FormData) {
  await verifySession();
  const id = String(formData.get("id") ?? "");
  const res = await prisma.feed.updateMany({
    where: { id, authorId: null, status: "draft", scheduledAt: { not: null } },
    data: { scheduledAt: null },
  });
  if (res.count > 0) {
    await logAudit({
      action: "feed.schedule",
      targetType: "feed",
      targetId: id,
      summary: `예약 취소(초안 보관): ${await feedLabel(id)}`,
    });
    revalidatePath("/admin", "layout");
  }
}

// 상단 고정·해제(관리자 글 목록). 최대 개수를 넘으면 그대로(목록 버튼이 막혀 있고, 넘긴 요청은 무시).
export async function pinFeedAction(formData: FormData) {
  await verifySession();
  const id = String(formData.get("id") ?? "");
  const pin = formData.get("pin") === "1";
  const res = await setFeedPinned(id, pin);
  if (!res.ok) return;
  await logAudit({
    action: "feed.pin",
    targetType: "feed",
    targetId: id,
    summary: `${pin ? "상단 고정" : "고정 해제"}: ${await feedLabel(id)}`,
  });
  revalidateFeed();
}

export async function deleteFeed(formData: FormData) {
  await verifySession();
  const id = String(formData.get("id") ?? "");
  const label = await feedLabel(id); // 삭제 전에 조회
  const commentIds = (
    await prisma.comment.findMany({
      where: { feedId: id },
      select: { id: true },
    })
  ).map((c) => c.id);
  await prisma.feed.delete({ where: { id } });
  await closeReportsFor("comment", commentIds); // 함께 지워진 댓글의 대기 신고(처리할 수 없음)
  await logAudit({
    action: "feed.delete",
    targetType: "feed",
    targetId: id,
    summary: `글 삭제: ${label}`,
  });
  revalidateFeed();
}

export async function setFeedVisibility(id: string, visibility: Visibility) {
  await verifySession();
  // 서버 액션 인자는 클라이언트가 임의로 보낼 수 있다 — 허용값 외는 무시.
  if (!isVisibility(visibility)) return;
  await prisma.feed.update({ where: { id }, data: { visibility } });
  await logAudit({
    action: "feed.visibility",
    targetType: "feed",
    targetId: id,
    summary: `공개범위 변경(${visibility}): ${await feedLabel(id)}`,
  });
  revalidateFeed();
}

// 수정 이력의 버전으로 되돌리기(관리자). 현재 버전은 이력으로 먼저 남아 되돌리기도 되돌릴 수 있다.
export async function restoreRevisionAction(revisionId: string) {
  await verifySession();
  const res = await restoreRevision(revisionId);
  if (!res.ok) redirect("/admin/feeds");
  if (res.changed) {
    await logAudit({
      action: "feed.restore",
      targetType: "feed",
      targetId: res.feedId,
      summary: `글 이전 버전으로 되돌림: ${res.title}`,
    });
    revalidateFeed();
  }
  redirect(`/admin/${res.feedId}/revisions?restored=${res.changed ? 1 : 0}`);
}
