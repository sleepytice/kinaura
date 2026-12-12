"use client";
import { useActionState } from "react";
import { logCall } from "../actions";
import { Button, inputCls } from "@/components/ui";

export function LogCallForm() {
  const [state, action, pending] = useActionState(logCall, null);
  return (
    <form action={action} className="mt-6 space-y-3">
      <input name="phone" placeholder="Mobile, e.g. 0491 570 156" className={inputCls} />
      <textarea name="note" rows={4} placeholder="e.g. Liam, lower back flared after gardening Sunday, 7/10, struggling to sit at work" className={inputCls} />
      {state?.error && <p className="text-sm text-red-700">{state.error}</p>}
      <Button disabled={pending}>{pending ? "Handing to Kina…" : "Hand to Kina"}</Button>
    </form>
  );
}
