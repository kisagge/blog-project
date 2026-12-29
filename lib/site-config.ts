import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/dal";
import { z } from "zod";
import type { ValueResult } from "@/lib/result";

const SINGLETON_ID = 1;

// 레이아웃·가드가 매 요청 쓰는 설정 값 셋을 한 행 조회로(예전엔 같은 행을 세 번 따로 읽었다).
// 소개 본문은 클 수 있어 내용 대신 "비었는지"만 SQL로. 저장하면 다음 요청부터 바로 반영(요청 넘는 캐시 없음).
export type SiteFlags = {
  publicEnabled: boolean;
  hasAbout: boolean;
  contactEmail: string;
};
export async function readSiteFlags(): Promise<SiteFlags> {
  const [row] = await prisma.$queryRaw<
    {
      publicEnabled: number | bigint | boolean;
      hasAbout: number | bigint;
      contactEmail: string;
    }[]
  >`SELECT publicEnabled, aboutContent <> '' AS hasAbout, contactEmail
    FROM "SiteConfig" WHERE id = ${SINGLETON_ID}`;
  // 설정 행이 없으면 기본값(공개 허용·소개 없음·문의 없음)
  return row
    ? {
        publicEnabled: Boolean(Number(row.publicEnabled)),
        hasAbout: Number(row.hasAbout) === 1,
        contactEmail: row.contactEmail ?? "",
      }
    : { publicEnabled: true, hasAbout: false, contactEmail: "" };
}
const getSiteFlags = cache(readSiteFlags);

// 공개 사이트 접근 허용 여부. 설정 row가 없으면 기본 허용(true).
export const getPublicEnabled = cache(
  async () => (await getSiteFlags()).publicEnabled,
);

// 어드민 토글용: 싱글톤 upsert.
export async function setPublicEnabled(enabled: boolean) {
  await prisma.siteConfig.upsert({
    where: { id: SINGLETON_ID },
    update: { publicEnabled: enabled },
    create: { id: SINGLETON_ID, publicEnabled: enabled },
  });
}

// 점검 모드라 지금 뷰어에게 공개 콘텐츠를 막아야 하는지(어드민은 점검 중에도 정상 이용).
export async function isPublicBlocked(): Promise<boolean> {
  if (await getPublicEnabled()) return false;
  return (await getSession())?.role !== "admin";
}

// 공개 페이지 가드: 점검 모드면서 어드민이 아니면 /maintenance로 보낸다.
export async function guardPublicAccess() {
  if (await isPublicBlocked()) redirect("/maintenance");
}

// 점검 중 피드·크롤러용 응답(RSS·llms.txt). 페이지 가드(/maintenance 리다이렉트)를 거치지 않는
// 라우트라 따로 막는다. 세션과 무관 — 피드 리더·봇은 비로그인이고 캐시되면 안 된다.
export function maintenanceResponse(): Response {
  return new Response("점검 중입니다. 잠시 후 다시 시도해 주세요.", {
    status: 503,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Retry-After": "3600",
      "Cache-Control": "no-store",
    },
  });
}

// ── 소개 페이지(/about) — 관리자가 마크다운으로 편집. 본문이 비면 페이지·내비 링크를 숨긴다. ──

export type About = { content: string; updatedAt: Date | null };

// 편집기용 원본(비어 있어도 반환).
export async function readAboutRaw(): Promise<About> {
  const c = await prisma.siteConfig.findUnique({
    where: { id: SINGLETON_ID },
    select: { aboutContent: true, aboutUpdatedAt: true },
  });
  return {
    content: c?.aboutContent ?? "",
    updatedAt: c?.aboutUpdatedAt ?? null,
  };
}

// 공개 페이지용: 본문이 없으면 null. 같은 요청의 page·metadata가 공유하도록 cache.
export async function readAbout(): Promise<About | null> {
  const about = await readAboutRaw();
  return about.content ? about : null;
}
export const getAbout = cache(readAbout);

// 내비·sitemap·llms.txt용 존재 여부 — 본문을 읽지 않는 가벼운 조회(레이아웃에서 매 요청 실행).
export async function readHasAbout(): Promise<boolean> {
  const n = await prisma.siteConfig.count({
    where: { id: SINGLETON_ID, NOT: { aboutContent: "" } },
  });
  return n > 0;
}
// 레이아웃(매 요청)은 한 번 읽기를 같이 쓴다.
export const hasAbout = cache(async () => (await getSiteFlags()).hasAbout);

// 저장: 앞뒤 공백 제거 후 싱글톤 upsert. 비우면 갱신 시각도 null(페이지 비노출 상태).
export async function setAbout(content: string) {
  const aboutContent = content.trim();
  const aboutUpdatedAt = aboutContent ? new Date() : null;
  await prisma.siteConfig.upsert({
    where: { id: SINGLETON_ID },
    update: { aboutContent, aboutUpdatedAt },
    create: { id: SINGLETON_ID, aboutContent, aboutUpdatedAt },
  });
}

// ── 문의 이메일 — 관리자가 설정. 비어 있으면 문의 화면(/contact)·메뉴·로그인 화면 안내 링크를 숨긴다. ──
// 예전엔 "관리자에게 문의해 주세요" 문구만 있고 연락처가 어디에도 없어, 차단·거절된 회원이 갈 곳이 없었다.

const CONTACT_EMAIL_MAX = 254;

export async function readContactEmail(): Promise<string> {
  const c = await prisma.siteConfig.findUnique({
    where: { id: SINGLETON_ID },
    select: { contactEmail: true },
  });
  return c?.contactEmail ?? "";
}
export const getContactEmail = cache(
  async () => (await getSiteFlags()).contactEmail,
);

// 저장: 앞뒤 공백 제거, 비우면 숨김. 형식이 틀리면 저장하지 않는다.
export async function setContactEmail(
  input: string,
): Promise<ValueResult<string>> {
  const contactEmail = input.trim();
  if (
    contactEmail &&
    (contactEmail.length > CONTACT_EMAIL_MAX ||
      !z.email().safeParse(contactEmail).success)
  )
    return { ok: false, error: "올바른 이메일 주소를 입력해 주세요." };
  await prisma.siteConfig.upsert({
    where: { id: SINGLETON_ID },
    update: { contactEmail },
    create: { id: SINGLETON_ID, contactEmail },
  });
  return { ok: true, value: contactEmail };
}
