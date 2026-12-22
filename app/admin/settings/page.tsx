import { verifySession } from "@/lib/dal";
import { getContactEmail, getPublicEnabled } from "@/lib/site-config";
import { getAdminNickname, getAdminNotifyOnComment } from "@/lib/admin-user";
import { setSitePublic } from "@/app/admin/site-actions";
import AdminNicknameForm from "./admin-nickname-form";
import AdminSessionsForm from "./admin-sessions-form";
import SmtpTestForm from "./smtp-test-form";
import { smtpStatus } from "@/lib/mailer";
import { adminPasswordWarnings } from "@/lib/env-check";
import AdminNotifyForm from "./admin-notify-form";
import ContactEmailForm from "./contact-email-form";

export const metadata = { title: "설정 · 관리자" };

export default async function AdminSettingsPage() {
  await verifySession(); // 레이아웃 가드는 페이지 렌더를 막지 못한다 — 데이터 조회 전에 직접(admin-guard.test)
  const [publicEnabled, adminNickname, notifyOnComment, contactEmail] =
    await Promise.all([
      getPublicEnabled(),
      getAdminNickname(),
      getAdminNotifyOnComment(),
      getContactEmail(),
    ]);
  const smtp = smtpStatus();
  const passwordWarnings = adminPasswordWarnings(process.env);

  return (
    <section>
      <h1 className="mb-6 text-xl font-semibold tracking-tight">설정</h1>
      {passwordWarnings.length > 0 && (
        // 기동은 막지 않고(운영 비밀번호를 미리 확인할 수 없어 배포가 실패할 수 있음) 여기서 알린다.
        <div
          role="status"
          className="mb-6 rounded-lg border border-amber-400/60 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-400/30 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <p className="font-medium">관리자 계정 보안</p>
          {passwordWarnings.map((w) => (
            <p key={w} className="mt-1">
              {w}
            </p>
          ))}
        </div>
      )}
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
      <AdminNicknameForm initial={adminNickname} />
      <ContactEmailForm initial={contactEmail} />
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
      <AdminNotifyForm
        initialOnComment={notifyOnComment}
        vapidKey={process.env.VAPID_PUBLIC_KEY}
      />
      <AdminSessionsForm />
    </section>
  );
}
