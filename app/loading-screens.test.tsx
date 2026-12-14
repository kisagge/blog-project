// 라우트 로딩 화면(loading.tsx): 느린 연결에서 링크를 눌러도 아무 반응이 없어 보이던 화면들에
// 즉시 뜨는 뼈대를 둔다. 접근성 기준을 화면마다 같은 방식으로 검사한다.
import { describe, expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ComponentType } from "react";

const SCREENS: [
  route: string,
  label: string,
  load: () => Promise<{ default: ComponentType }>,
][] = [
  ["/feed", "피드", () => import("@/app/feed/(list)/loading")],
  ["/feed/[slug]", "글", () => import("@/app/feed/[slug]/loading")],
  ["/feed/popular", "인기 글", () => import("@/app/feed/popular/loading")],
  ["/feed/tags", "태그", () => import("@/app/feed/tags/loading")],
  ["/community", "커뮤니티", () => import("@/app/community/loading")],
  ["/following", "팔로잉", () => import("@/app/following/loading")],
  ["/archive", "아카이브", () => import("@/app/archive/loading")],
  ["/series", "시리즈", () => import("@/app/series/loading")],
  ["/u/[id]", "프로필", () => import("@/app/u/[id]/loading")],
  ["/account", "계정", () => import("@/app/account/loading")],
  ["/notifications", "알림", () => import("@/app/notifications/loading")],
  ["/df", "던파 캐릭터", () => import("@/app/df/loading")],
  ["/admin", "관리자 화면", () => import("@/app/admin/loading")],
  ["/search", "검색 결과", () => import("@/app/search/loading")],
];

describe.each(SCREENS)("%s 로딩 화면", (route, label, load) => {
  test("화면 낭독기에 '불러오는 중'을 알리고, 뼈대는 숨김·움직임 줄이기 존중", async () => {
    const { default: Loading } = await load();
    const { container } = render(<Loading />);
    expect(screen.getByRole("status")).toHaveTextContent(
      `${label} 불러오는 중…`,
    );
    const skeleton = container.querySelector('[aria-hidden="true"]');
    expect(skeleton).not.toBeNull();
    expect(skeleton!.className).toContain("animate-pulse");
    expect(skeleton!.className).toContain("motion-reduce:animate-none");
  });

  test("랜드마크는 main 하나(관리자는 레이아웃의 main 안), 가짜 제목·포커스 요소 없음", async () => {
    const { default: Loading } = await load();
    const { container } = render(<Loading />);
    expect(screen.queryAllByRole("main")).toHaveLength(
      route === "/admin" ? 0 : 1,
    );
    expect(screen.queryAllByRole("heading")).toHaveLength(0);
    expect(
      container.querySelectorAll("a, button, input, [tabindex]"),
    ).toHaveLength(0);
  });
});
