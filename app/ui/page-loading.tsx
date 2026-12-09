// 라우트 로딩 화면(loading.tsx) 공용 뼈대. 링크를 누른 즉시(미리 받아 둔 상태로) 떠서, 느린 연결에서도
// 화면이 반응하고 있음을 보여 준다. 실제 페이지와 같은 폭·여백으로 그려 내용이 들어올 때 덜 흔들리게 한다.
// 접근성: 화면 낭독기엔 "○○ 불러오는 중…"만 알리고(role=status), 뼈대 자체는 숨긴다(aria-hidden).
// 가짜 제목·링크는 두지 않으며, 움직임 줄이기 설정이면 깜빡임을 멈춘다.

const LAYOUT = {
  // 글 목록·상세 등(max-w-3xl)
  wide: "mx-auto w-full max-w-3xl flex-1 px-6 py-12",
  // 계정·프로필(max-w-2xl)
  narrow: "mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-16",
  // 관리자: 레이아웃이 이미 폭·main을 가짐
  inset: "",
} as const;

export function PageLoading({
  label,
  layout = "wide",
  children,
}: {
  label: string;
  layout?: keyof typeof LAYOUT;
  children: React.ReactNode;
}) {
  const body = (
    <>
      <p role="status" className="sr-only">
        {label} 불러오는 중…
      </p>
      <div
        aria-hidden="true"
        className="flex animate-pulse flex-col gap-6 motion-reduce:animate-none"
      >
        {children}
      </div>
    </>
  );
  // 관리자 레이아웃은 본문을 이미 <main>으로 감싼다 — 랜드마크를 중복하지 않는다.
  if (layout === "inset") return <div aria-busy="true">{body}</div>;
  return (
    <main aria-busy="true" className={LAYOUT[layout]}>
      {body}
    </main>
  );
}

export function Bar({ className = "" }: { className?: string }) {
  return (
    <div className={`rounded bg-black/10 dark:bg-white/10 ${className}`} />
  );
}

// 페이지 제목 자리
export function TitleBar() {
  return <Bar className="h-8 w-32" />;
}

// 글·카드 목록(제목 + 요약 2줄 + 메타)
export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-8">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex flex-col gap-3">
          <Bar className="h-5 w-3/4" />
          <Bar className="h-3 w-full opacity-70" />
          <Bar className="h-3 w-5/6 opacity-70" />
          <Bar className="h-3 w-32 opacity-50" />
        </div>
      ))}
    </div>
  );
}

// 글 상세(제목·메타·본문 문단)
export function ArticleSkeleton() {
  return (
    <>
      <div className="flex flex-col gap-3">
        <Bar className="h-9 w-4/5" />
        <Bar className="h-4 w-48 opacity-60" />
      </div>
      {[0, 1, 2].map((p) => (
        <div key={p} className="flex flex-col gap-2">
          <Bar className="h-4 w-full opacity-70" />
          <Bar className="h-4 w-full opacity-70" />
          <Bar className="h-4 w-11/12 opacity-70" />
          <Bar className="h-4 w-2/3 opacity-70" />
        </div>
      ))}
    </>
  );
}

// 회원 프로필(아바타·이름·소개 + 목록)
export function ProfileSkeleton() {
  return (
    <>
      <div className="flex items-start gap-4">
        <div className="size-20 shrink-0 rounded-full bg-black/10 dark:bg-white/10" />
        <div className="flex flex-1 flex-col gap-3 pt-2">
          <Bar className="h-7 w-40" />
          <Bar className="h-4 w-56 opacity-60" />
        </div>
      </div>
      <ListSkeleton rows={3} />
    </>
  );
}

// 폼·설정 화면(라벨 + 입력칸 반복)
export function FormSkeleton({ fields = 3 }: { fields?: number }) {
  return (
    <div className="flex flex-col gap-5">
      {Array.from({ length: fields }, (_, i) => (
        <div key={i} className="flex flex-col gap-2">
          <Bar className="h-4 w-24 opacity-70" />
          <Bar className="h-10 w-full opacity-50" />
        </div>
      ))}
    </div>
  );
}
