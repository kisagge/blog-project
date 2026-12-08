import { verifySession } from "@/lib/dal";
import { getPublicEnabled } from "@/lib/site-config";
import { getAdminNickname } from "@/lib/admin-user";
import {
  setSitePublic,
  setAdminNicknameAction,
} from "@/app/admin/site-actions";
import AdminSessionsForm from "./admin-sessions-form";
import SmtpTestForm from "./smtp-test-form";
import { smtpStatus } from "@/lib/mailer";

export const metadata = { title: "설정 · 관리자" };

export default async function AdminSettingsPage() {
  await verifySession(); // 레이아웃 가드는 페이지 렌더를 막지 못한다 — 데이터 조회 전에 직접(admin-guard.test)
  const [publicEnabled, adminNickname] = await Promise.all([
    getPublicEnabled(),
    getAdminNickname(),
  ]);
  const smtp = smtpStatus();

  return (
    <section>
      <h1 className="mb-6 text-xl font-semibold tracking-tight">설정</h1>
      <div className="flex items-center justify-between gap-3 rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
        <div className="min-w-0">
          <p className="font-medium">사이트 공개 상태</p>
          <p className="mt-0.5 text-sm text-zinc-500">
            {publicEnabled
              ? "공개 중 — 누구나 홈·피드를 볼 수 있습니다."
              : "점검 중 — 비로그인 방문자는 점검 안내만 보이고, 관리자만 이용할 수 있습니다."}
          </p>
        </div>
        <form action={setSitePublic} className="shrink-0">
          <input
            type="hidden"
            name="enabled"
            value={publicEnabled ? "false" : "true"}
          />
          <button
            type="submit"
            className={
              publicEnabled
                ? "rounded border border-red-300 px-3 py-1.5 text-sm text-red-600 dark:text-red-400"
                : "bg-foreground text-background rounded px-3 py-1.5 text-sm font-medium"
            }
          >
            {publicEnabled ? "점검 모드로 전환" : "사이트 공개로 전환"}
          </button>
        </form>
      </div>
      <div className="mt-6 rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
        <label htmlFor="admin-nickname" className="font-medium">
          관리자 닉네임
        </label>
        <p id="admin-nickname-hint" className="mt-0.5 text-sm text-zinc-500">
          댓글 작성 시 표시되는 이름입니다.
        </p>
        <form action={setAdminNicknameAction} className="mt-3 flex gap-2">
          <input
            id="admin-nickname"
            aria-describedby="admin-nickname-hint"
            name="nickname"
            defaultValue={adminNickname}
            maxLength={20}
            className="rounded border border-black/15 bg-transparent px-3 py-1.5 text-sm dark:border-white/20"
          />
          <button
            type="submit"
            className="bg-foreground text-background rounded px-3 py-1.5 text-sm font-medium"
          >
            저장
          </button>
        </form>
      </div>
      <section
        aria-labelledby="smtp-heading"
        className="mt-6 rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]"
      >
        <h2 id="smtp-heading" className="font-medium">
          메일 발송(SMTP)
        </h2>
        {smtp.configured ? (
          <>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-zinc-500">서버</dt>
              <dd className="break-all">
                {smtp.host}:{smtp.port} ({smtp.secure ? "TLS" : "STARTTLS"})
              </dd>
              <dt className="text-zinc-500">사용자</dt>
              <dd>
                {smtp.user ?? "없음"} · 비밀번호{" "}
                {smtp.hasPassword ? "설정됨" : "없음"}
              </dd>
              <dt className="text-zinc-500">보내는 주소</dt>
              <dd className="break-all">{smtp.from}</dd>
            </dl>
            <SmtpTestForm />
          </>
        ) : (
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">
            설정되지 않음 — 비밀번호 재설정 코드·가입 결과 안내 메일을 보내지
            않고 서버 로그에만 남깁니다. 서버 <code>.env</code>에{" "}
            <code>SMTP_HOST</code> 등을 설정하세요.
          </p>
        )}
      </section>
      <AdminSessionsForm />
    </section>
  );
}
