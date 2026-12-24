import type { ComponentPropsWithoutRef, ReactElement } from "react";
import type { Element } from "hast";
import ReactMarkdown, { type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import rehypeSlug from "rehype-slug";
import rehypeHighlight from "rehype-highlight";
import CodeCopyButton from "@/app/code-copy-button";
import ZoomableImage from "@/app/zoomable-image";
import { UPLOAD_URL_RE } from "@/lib/upload";
import YouTubeEmbed from "@/app/youtube-embed";
import MermaidDiagram from "@/app/mermaid-diagram";
import {
  REHYPE_KATEX,
  REMARK_MATH,
  hastText,
  rehypeCallouts,
  rehypeEmbeds,
  rehypeFigures,
  rehypeMarkLinkedImages,
} from "@/lib/markdown-plugins";

// 본문 이미지: 업로드 URL의 ?w&h를 width/height로 부여해 로드 전 공간을 예약(CLS 방지) +
// loading="lazy"로 지연 로드. 쿼리 없는(외부) 이미지는 lazy만 적용.
// 클릭 확대(ZoomableImage)를 씌우되, 링크 안 이미지(rehypeMarkLinkedImages)는 a 안 button 중첩을
// 피하려 평범한 img로 둔다(클릭은 링크 이동).
function MdImg({
  src,
  alt,
  title,
  node,
}: {
  src?: string | Blob;
  alt?: string;
  title?: string;
  node?: Element;
}) {
  const url = typeof src === "string" ? src : undefined;
  let width: number | undefined;
  let height: number | undefined;
  if (url) {
    try {
      const q = new URL(url, "http://x").searchParams;
      const w = Number(q.get("w"));
      const h = Number(q.get("h"));
      if (w > 0 && h > 0) {
        width = w;
        height = h;
      }
    } catch {
      /* 잘못된 URL — 속성 없이 렌더 */
    }
  }
  if (url && !node?.properties.dataLinked) {
    return (
      <ZoomableImage
        src={url}
        alt={alt ?? ""}
        title={title}
        width={width}
        height={height}
      />
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={alt ?? ""}
      title={title}
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
    />
  );
}

// 회원 글 본문(externalImages="link"): 이 사이트 업로드만 그림으로, 다른 사이트 이미지는 불러오지 않고 링크로 —
// 글을 연 독자의 IP·기기 정보가 그 서버로 넘어가지 않게(누르면 독자가 골라서 여는 것). 저장 때 이미 거르지만
// (lib/member-images) 그 전에 쓴 글을 위해 표시에서도. 링크 안 이미지면 a 중첩을 피해 글자만.
function MdImgSiteOnly(props: Parameters<typeof MdImg>[0]) {
  const url = typeof props.src === "string" ? props.src : "";
  if (UPLOAD_URL_RE.test(url)) return <MdImg {...props} />;
  const label = `외부 이미지: ${props.alt || url}`;
  if (props.node?.properties.dataLinked)
    return <span className="text-sm text-zinc-500">[{label}]</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="nofollow noopener noreferrer ugc"
      className="text-sm text-zinc-500"
    >
      [{label}]
    </a>
  );
}

type WithNode<T extends keyof React.JSX.IntrinsicElements> =
  ComponentPropsWithoutRef<T> & { node?: Element };

// 펜스 코드블록: 상단 바(언어 라벨 + 복사 버튼) + 가로 스크롤 pre.
// 복사 원문은 하이라이트 span을 걷어낸 hast 텍스트(끝 개행 1개 제거). 스크롤 영역이라 키보드 포커스 가능.
function MdPre({ node, children }: WithNode<"pre">) {
  const code = node?.children.find(
    (c): c is Element => c.type === "element" && c.tagName === "code",
  );
  const classes = code?.properties.className;
  const lang = Array.isArray(classes)
    ? classes
        .map(String)
        .find((c) => c.startsWith("language-"))
        ?.slice("language-".length)
    : undefined;
  const text = code ? hastText(code).replace(/\n$/, "") : "";
  // ```mermaid → 다이어그램(화면 근처에서만 Mermaid 로드).
  if (lang === "mermaid") return <MermaidDiagram code={text} />;
  return (
    <div className="overflow-hidden rounded bg-zinc-100 text-sm dark:bg-zinc-900">
      <div className="flex items-center justify-between border-b border-black/[.06] px-4 py-1 text-xs text-zinc-600 dark:border-white/[.1] dark:text-zinc-400">
        <span>{lang}</span>
        <CodeCopyButton code={text} />
      </div>
      <pre tabIndex={0} className="overflow-x-auto p-4">
        {children}
      </pre>
    </div>
  );
}

// 본문 h2·h3(목차 대상) 옆에 섹션 딥링크(#). 링크를 헤딩 밖에 둬 헤딩의 접근 가능한 이름을 오염시키지 않음.
// 호버·포커스 시 노출, 호버 없는 터치 기기에선 항상 노출. GFM 각주의 sr-only 제목은 앵커 제외.
function anchored(Tag: "h2" | "h3") {
  return function MdHeading({ node, id, children, ...rest }: WithNode<"h2">) {
    const heading = (
      <Tag id={id} {...rest}>
        {children}
      </Tag>
    );
    if (!id || rest.className?.includes("sr-only")) return heading;
    return (
      <div className="group flex items-baseline gap-2">
        {heading}
        <a
          href={`#${id}`}
          aria-label={`${node ? hastText(node) : id} 섹션 링크`}
          className="text-zinc-500 no-underline! opacity-0 group-hover:opacity-100 focus-visible:opacity-100 print:hidden [@media(hover:none)]:opacity-100"
        >
          #
        </a>
      </div>
    );
  };
}

// rehypeEmbeds가 표시한 단독 YouTube 링크 → 파사드 플레이어. 그 외 div(콜아웃 등)는 그대로.
// thumbnail=false(회원 글)면 썸네일을 외부에서 불러오지 않는다.
function MdDiv(props: WithNode<"div">) {
  return <EmbedDiv {...props} thumbnail />;
}
function MdDivNoThumb(props: WithNode<"div">) {
  return <EmbedDiv {...props} thumbnail={false} />;
}
function EmbedDiv({
  node,
  children,
  thumbnail,
  ...rest
}: WithNode<"div"> & { thumbnail: boolean }) {
  const p = node?.properties;
  if (p?.dataEmbed === "youtube" && typeof p.dataVideoId === "string") {
    const a = node?.children.find(
      (c): c is Element => c.type === "element" && c.tagName === "a",
    );
    return (
      <YouTubeEmbed
        id={p.dataVideoId}
        start={typeof p.dataStart === "number" ? p.dataStart : undefined}
        title={typeof p.dataTitle === "string" ? p.dataTitle : undefined}
        href={String(a?.properties.href ?? "")}
        thumbnail={thumbnail}
      />
    );
  }
  return <div {...rest}>{children}</div>;
}

// GFM 작업 목록(`- [x]`)의 체크박스: 읽기 전용 표시라 이름이 없으면 보조기술이 "체크박스"로만 읽는다.
function MdInput({ node, ...rest }: WithNode<"input">) {
  void node;
  if (rest.type !== "checkbox") return <input {...rest} />;
  return (
    <input
      {...rest}
      aria-label={rest.checked ? "완료한 항목" : "미완료 항목"}
    />
  );
}

const components: Options["components"] = {
  div: MdDiv,
  input: MdInput,
  img: MdImg,
  pre: MdPre,
  h2: anchored("h2"),
  h3: anchored("h3"),
};

// GFM 각주 라벨 한국어화(기본 "Footnotes"/"Back to reference 1").
const remarkRehypeOptions: Options["remarkRehypeOptions"] = {
  footnoteLabel: "각주",
  footnoteBackLabel: (i, r) =>
    `${i + 1}${r > 1 ? `-${r}` : ""}번 각주 참조 위치로 돌아가기`,
};

// 게시 글 본문과 작성 미리보기가 공유하는 마크다운 렌더러.
// react-markdown은 기본적으로 raw HTML을 렌더하지 않아(별도 rehype-raw 없음) XSS에 안전.
// 서버(글 상세)·클라이언트(에디터 미리보기) 양쪽에서 사용 — 복사 버튼만 클라이언트 섬.
// 코드블록은 rehype-highlight(highlight.js)로 하이라이트(글 상세는 서버 렌더).
// 토큰 색은 globals.css의 .hljs-* 규칙(3테마 정합). 펜스 코드는 인라인 code 배경을 무력화.
// `> [!NOTE]` 등 콜아웃은 rehypeCallouts, 캡션 있는 단독 이미지는 rehypeFigures(figure/figcaption),
// 단독 YouTube 링크는 rehypeEmbeds → 클릭 시 로드하는 플레이어(YouTubeEmbed),
// 인용문·각주·콜아웃·캡션 스타일은 globals.css의 .md-content 규칙.
const siteOnlyComponents: Options["components"] = {
  ...components,
  img: MdImgSiteOnly,
  div: MdDivNoThumb,
};

// 신고로 가린 회원 글(관리자만 봄): 업로드 이미지가 공개 폴더 밖으로 옮겨져 있으니(lib/hidden-uploads) 관리자 전용 주소로.
function MdImgHidden(props: Parameters<typeof MdImg>[0]) {
  const url = typeof props.src === "string" ? props.src : "";
  if (!UPLOAD_URL_RE.test(url)) return <MdImgSiteOnly {...props} />;
  return (
    <MdImg
      {...props}
      src={url.replace(/^\/uploads\//, "/admin/hidden-uploads/")}
    />
  );
}
const hiddenComponents: Options["components"] = {
  ...siteOnlyComponents,
  img: MdImgHidden,
};

// externalImages: "allow"(관리자 글·소개 — 지금처럼) | "link"(회원 글 — 다른 사이트 이미지는 링크로,
// 유튜브 썸네일도 외부에서 불러오지 않음).
// 같은 본문은 다시 변환하지 않는다 — 파싱·플러그인(하이라이트·KaTeX 등)·JSX 변환이 글 상세 한 번에 수십 ms를 동기로
// 써(10KB·코드블록 40개에서 약 50ms) 그동안 다른 요청·SSE가 멈췄다. react-markdown의 Markdown은 훅 없는 동기 함수라
// 결과(React 요소 트리 — 변경 불가)를 그대로 재사용할 수 있다. 키 = 변형(컴포넌트 묶음) + 본문, 최근 MD_CACHE_MAX개.
// 클라이언트(에디터 미리보기)에서도 같은 모듈이 돌지만 메모리 안에서 개수 상한으로만 쌓인다.
const MD_CACHE_MAX = 50;
const mdCache = new Map<string, ReactElement>();

const PLUGINS: Pick<
  Options,
  "remarkPlugins" | "remarkRehypeOptions" | "rehypePlugins"
> = {
  remarkPlugins: [remarkGfm, [remarkMath, REMARK_MATH]],
  remarkRehypeOptions,
  rehypePlugins: [
    rehypeSlug,
    // KaTeX(HTML + 스크린리더용 MathML)를 서버에서 렌더 → 글 상세 독자에게 추가 JS 0.
    [rehypeKatex, { ...REHYPE_KATEX, output: "htmlAndMathml" }],
    // math·mermaid 코드블록은 하이라이트 대상 아님(수식은 위에서, 다이어그램은 MdPre가 처리).
    [rehypeHighlight, { plainText: ["math", "mermaid"] }],
    rehypeCallouts,
    rehypeFigures,
    rehypeEmbeds,
    rehypeMarkLinkedImages,
  ],
};

const VARIANTS = {
  allow: components,
  link: siteOnlyComponents,
  hidden: hiddenComponents,
} as const;

function renderMarkdown(
  content: string,
  variant: keyof typeof VARIANTS,
): ReactElement {
  const key = `${variant}\u0000${content}`;
  const hit = mdCache.get(key);
  if (hit) {
    mdCache.delete(key); // 최근 사용으로(Map은 삽입 순서 유지)
    mdCache.set(key, hit);
    return hit;
  }
  const tree = ReactMarkdown({
    ...PLUGINS,
    components: VARIANTS[variant],
    children: content,
  });
  mdCache.set(key, tree);
  while (mdCache.size > MD_CACHE_MAX)
    mdCache.delete(mdCache.keys().next().value!);
  return tree;
}

export default function MarkdownContent({
  content,
  externalImages = "allow",
  uploads = "public",
}: {
  content: string;
  externalImages?: "allow" | "link";
  uploads?: "public" | "hidden"; // "hidden": 신고로 가린 회원 글 — 업로드 이미지를 관리자 전용 주소로
}) {
  const variant =
    uploads === "hidden"
      ? "hidden"
      : externalImages === "link"
        ? "link"
        : "allow";
  return (
    <div className="md-content flex flex-col gap-4 leading-7 [&_.task-list-item]:list-none [&_a]:underline [&_code]:rounded [&_code]:bg-zinc-100 [&_code]:px-1 dark:[&_code]:bg-zinc-800 [&_h1]:scroll-mt-24 [&_h1]:text-2xl [&_h1]:font-semibold [&_h2]:scroll-mt-24 [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:scroll-mt-24 [&_h3]:text-lg [&_h3]:font-semibold [&_img]:h-auto [&_img]:max-w-full [&_img]:rounded [&_li]:ml-5 [&_ol]:list-decimal [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_table]:w-full [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:px-2 [&_th]:py-1 [&_ul]:list-disc">
      {renderMarkdown(content, variant)}
    </div>
  );
}
