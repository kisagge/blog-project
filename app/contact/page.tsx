import { notFound } from "next/navigation";
import { getContactEmail } from "@/lib/site-config";
import ContactEmail from "./contact-email";

export const metadata = { title: "문의" };

// 문의 — 관리자가 설정한 이메일로 안내. 설정이 없으면 404(빈 화면으로 보내지 않게, 링크도 숨겨진다).
// 점검 모드 가드를 두지 않는다: 점검·차단 중에도 연락할 수 있어야 하는 화면이다(콘텐츠 없음).
// 주소는 HTML에 그대로 넣지 않고 버튼을 눌러야 보이게(주소 수집 봇 회피) — 뒤집어 base64로 넘긴다.
export default async function ContactPage() {
  const email = await getContactEmail();
  if (!email) notFound();
  const encoded = Buffer.from([...email].reverse().join("")).toString("base64");
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-6 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">문의</h1>
      <p className="max-w-prose text-zinc-600 dark:text-zinc-400">
        계정 이용 제한, 가입 결과, 그 밖에 궁금한 점은 아래 이메일로 보내
        주세요. 가입한 이메일 주소와 닉네임을 함께 적어 주시면 빨리 확인할 수
        있습니다.
      </p>
      <ContactEmail encoded={encoded} />
    </main>
  );
}
