import { Wordmark } from "@/components/bloom";
import { LoginForm } from "./form";

export default function LoginPage() {
  const demo = process.env.SHOW_DEMO_LOGINS !== "false";
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <Wordmark />
          <p className="mt-3 text-sm text-muted">Sign in to your clinic workspace</p>
        </div>
        <LoginForm />
        {demo && (
          <p className="mt-6 rounded-xl bg-white p-3 text-xs text-muted">
            Demo: <b>alex@demo.kinaura.ai</b> (physio) or <b>jess@demo.kinaura.ai</b> (reception), password <b>kinaura-demo</b>.
          </p>
        )}
      </div>
    </main>
  );
}
