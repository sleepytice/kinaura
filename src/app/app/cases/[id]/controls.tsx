"use client";
import { useState, useTransition } from "react";
import { assignPractitioner, changeStatus, replyToPatient } from "../../actions";
import { Button, inputCls } from "@/components/ui";

export function ReplyBox({ caseId }: { caseId: string }) {
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="mt-4 flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          await replyToPatient(caseId, text);
          setText("");
        });
      }}
    >
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Message the patient yourself…" className={inputCls} />
      <Button variant="ghost" disabled={pending || !text.trim()}>
        Send
      </Button>
    </form>
  );
}

export function StatusActions({ caseId, status }: { caseId: string; status: string }) {
  const [pending, start] = useTransition();
  const act = (s: Parameters<typeof changeStatus>[1]) => start(() => changeStatus(caseId, s));
  return (
    <div className="flex gap-2">
      {status !== "closed" && (
        <Button variant="ghost" disabled={pending} onClick={() => act("closed")}>
          {status === "escalated" || status === "needs_attention" ? "Resolved, close case" : "Close case"}
        </Button>
      )}
      {status === "closed" && (
        <Button variant="ghost" disabled={pending} onClick={() => act("intake")}>
          Reopen
        </Button>
      )}
    </div>
  );
}

export function AssignSelect({ caseId, value, options }: { caseId: string; value: string; options: { id: string; name: string }[] }) {
  const [pending, start] = useTransition();
  return (
    <select
      disabled={pending}
      defaultValue={value}
      onChange={(e) => start(() => assignPractitioner(caseId, e.target.value))}
      className="rounded-xl border border-line bg-white px-3 py-2 text-sm"
    >
      <option value="">Unassigned</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}
