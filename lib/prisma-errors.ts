// Prisma 유일 제약 위반(P2002)이 특정 칼럼 때문인지. 드라이버 어댑터(better-sqlite3)는 칼럼 이름을
// meta.target이 아니라 meta.driverAdapterError.cause.constraint.fields에 담는다(실제 오류 객체로 확인) — 둘 다 본다.
export function isUniqueViolation(e: unknown, field: string): boolean {
  const err = e as {
    code?: string;
    meta?: {
      target?: unknown; // 기본 엔진
      driverAdapterError?: { cause?: { constraint?: { fields?: string[] } } };
    };
  };
  if (err?.code !== "P2002") return false;
  const fields = err.meta?.driverAdapterError?.cause?.constraint?.fields ?? [
    String(err.meta?.target ?? ""),
  ];
  return fields.some((f) => f.includes(field));
}
