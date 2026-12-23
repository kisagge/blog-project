// 신고 사유 — 서버(reports.ts)·클라이언트(report-button) 공용이라 server-only 아님.
export type ReportReason = "spam" | "abuse" | "illegal" | "etc";
// user: 회원 프로필(닉네임·소개·사진) — 가리지 않고 관리자가 초기화한다(lib/reports resetReportedProfile).
export type ReportTargetType = "comment" | "feed" | "user";

export const REPORT_REASONS: Record<ReportReason, string> = {
  spam: "스팸·광고",
  abuse: "욕설·혐오",
  illegal: "음란·불법",
  etc: "기타",
};

export const REPORT_REASON_ORDER: ReportReason[] = [
  "spam",
  "abuse",
  "illegal",
  "etc",
];
