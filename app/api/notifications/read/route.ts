import { z } from "zod";
import {
  markNotificationRead,
  notificationRecipientId,
} from "@/lib/notifications";

// 알림 하나 읽음 — 알림 센터에서 그 알림을 누를 때 keepalive fetch로 부른다(서버 액션은 바로 이어지는
// 페이지 이동에 끊길 수 있다). 받는 사람 본인 알림만(markNotificationRead가 userId로 거른다).
// 쿠키가 SameSite=Lax라 다른 사이트에서 보낸 POST에는 세션이 실리지 않는다.
export const dynamic = "force-dynamic";

const Body = z.object({ id: z.string().min(1).max(64) });

export async function POST(req: Request) {
  const recipientId = await notificationRecipientId();
  if (!recipientId) return new Response(null, { status: 401 });
  let parsed;
  try {
    parsed = Body.safeParse(JSON.parse(await req.text()));
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!parsed.success) return new Response(null, { status: 400 });
  await markNotificationRead(recipientId, parsed.data.id);
  return new Response(null, { status: 204 });
}
