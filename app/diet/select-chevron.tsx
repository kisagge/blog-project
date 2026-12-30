// 드롭다운 화살표 — 기본 화살표는 오른쪽 끝에 붙어 있어 숨기고(select에 appearance-none pr-9), 안쪽으로 들여 그린다.
// 글자색을 따라 다크 모드도 맞고, 화면 읽기 프로그램엔 숨김. select와 함께 relative 틀 안에 둔다.
export default function SelectChevron() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="currentColor"
      className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-zinc-500"
    >
      <path
        fillRule="evenodd"
        d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.17l3.71-3.94a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
        clipRule="evenodd"
      />
    </svg>
  );
}
