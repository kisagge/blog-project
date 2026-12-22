import SignupForm from "./signup-form";
import { turnstileSiteKey } from "@/lib/turnstile";
import ContactHint from "@/app/contact-hint";

export const metadata = { title: "회원가입" };

export default async function SignupPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center gap-8 px-6 py-24">
      <h1 className="text-2xl font-semibold tracking-tight">회원가입</h1>
      <SignupForm siteKey={turnstileSiteKey()} />
      <ContactHint />
    </main>
  );
}
