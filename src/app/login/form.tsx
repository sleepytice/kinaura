"use client";
import { useActionState } from "react";
import { loginAction } from "./actions";
import { Button, inputCls } from "@/components/ui";

export function LoginForm() {
  const [error, action, pending] = useActionState(loginAction, null);
  return (
    <form action={action} className="space-y-3">
      <input name="email" type="email" required placeholder="Work email" className={inputCls} autoComplete="username" />
      <input name="password" type="password" required placeholder="Password" className={inputCls} autoComplete="current-password" />
      {error && <p className="text-sm text-red-700">{error}</p>}
      <Button disabled={pending} className="w-full">
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
