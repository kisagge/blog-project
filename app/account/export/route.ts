import { getSession } from "@/lib/dal";
import { allowAction, TOO_MANY_REQUESTS } from "@/lib/rate-limit";
import { buildMemberExport } from "@/lib/member-export";
import { kstDay } from "@/lib/kst";

export const dynamic = "force-dynamic";

// 회원 내 데이터 내려받기(JSON 첨부). 회원 본인만, 한 시간에 몇 번까지(글·댓글을 모두 읽는 무거운 요청).
export async function GET() {
  const session = await getSession();
  if (session?.role !== "member")
    return new Response("로그인이 필요합니다.", { status: 401 });
  if (!allowAction("dataExport", session.userId))
    return new Response(TOO_MANY_REQUESTS, { status: 429 });
  const data = await buildMemberExport(session.userId);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="by-playground-my-data-${kstDay()}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
