"use client";
import { useState, useTransition } from "react";
import type { PlanContent } from "@/lib/types";
import { approvePlan, reviseWithKina, savePlan } from "../../actions";
import { Button, Card, inputCls } from "@/components/ui";
import { Bloom } from "@/components/bloom";

type ChatMsg = { id: string; role: string; body: string };

export function PlanPanel(props: {
  caseId: string;
  plan: PlanContent;
  version: number;
  approved: boolean;
  approvedAt: string | null;
  publicUrl: string | null;
  canApprove: boolean;
  chat: ChatMsg[];
}) {
  const [editing, setEditing] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div>
          <h2 className="text-sm font-medium">{props.approved ? "Plan sent to the patient" : "Draft plan for the patient"}</h2>
          <p className="text-xs text-muted">
            Version {props.version}
            {props.approved ? ` · approved ${props.approvedAt}` : " · nothing is sent until you approve"}
          </p>
        </div>
        {!props.approved && (
          <Button variant="ghost" onClick={() => setEditing((e) => !e)}>
            {editing ? "Cancel edit" : "Edit directly"}
          </Button>
        )}
      </div>

      {editing ? (
        <PlanEditor
          plan={props.plan}
          onSave={(content) =>
            start(async () => {
              const r = await savePlan(props.caseId, content);
              if ("error" in r) setError(r.error ?? null);
              else setEditing(false);
            })
          }
          pending={pending}
        />
      ) : (
        <PlanView plan={props.plan} />
      )}

      {!props.approved && (
        <div className="border-t border-line bg-paper/60 p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium">
            <Bloom size={18} /> Review with Kina
          </div>
          <div className="space-y-2">
            {props.chat.map((m) => (
              <div key={m.id} className={`text-sm ${m.role === "kina" ? "text-ink" : "text-muted"}`}>
                <b>{m.role === "kina" ? "Kina" : "You"}:</b> {m.body}
              </div>
            ))}
          </div>
          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              start(async () => {
                const r = await reviseWithKina(props.caseId, instruction);
                if (r.error) setError(r.error);
                else setInstruction("");
              });
            }}
          >
            <input
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder='e.g. "swap step-downs for wall sits, 3 x 30s"'
              className={inputCls}
            />
            <Button variant="ghost" disabled={pending || !instruction.trim()}>
              {pending ? "Kina's on it…" : "Ask Kina"}
            </Button>
          </form>
          {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
          {props.canApprove ? (
            <Button
              className="mt-4 w-full py-3"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await approvePlan(props.caseId);
                  if (r.error) setError(r.error);
                })
              }
            >
              Approve and send to patient
            </Button>
          ) : (
            <p className="mt-4 text-center text-xs text-muted">A physio needs to approve this plan.</p>
          )}
          <p className="mt-2 text-center text-xs text-muted">Sends the plan link by text, writes it to the Nookal treatment note, and offers the soonest review.</p>
        </div>
      )}
      {props.approved && props.publicUrl && (
        <div className="border-t border-line p-4 text-sm">
          Patient&apos;s plan page:{" "}
          <a href={props.publicUrl} target="_blank" className="underline">
            open
          </a>
        </div>
      )}
    </Card>
  );
}

function PlanView({ plan }: { plan: PlanContent }) {
  const list = (title: string, xs: string[]) =>
    xs.length ? (
      <div>
        <h3 className="text-xs font-medium uppercase tracking-wide text-muted">{title}</h3>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
          {xs.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      </div>
    ) : null;
  return (
    <div className="space-y-4 p-4">
      <div>
        <h3 className="text-lg font-medium">{plan.title}</h3>
        <p className="mt-1 text-sm">{plan.summary}</p>
      </div>
      {list("Do now", plan.doNow)}
      {list("Ease off", plan.avoid)}
      <div>
        <h3 className="text-xs font-medium uppercase tracking-wide text-muted">Exercises</h3>
        <div className="mt-1 space-y-2">
          {plan.exercises.map((e, i) => (
            <div key={i} className="rounded-xl bg-paper p-3 text-sm">
              <div className="font-medium">
                {e.name} <span className="font-normal text-muted">· {e.dosage}</span>
              </div>
              <div className="text-muted">{e.instructions}</div>
            </div>
          ))}
        </div>
      </div>
      {list("Call us if", plan.seekHelpIf)}
      <p className="text-sm text-muted">{plan.followUp}</p>
    </div>
  );
}

function PlanEditor({ plan, onSave, pending }: { plan: PlanContent; onSave: (p: PlanContent) => void; pending: boolean }) {
  const [p, setP] = useState<PlanContent>(structuredClone(plan));
  const lines = (k: "doNow" | "avoid" | "seekHelpIf") => (
    <label className="block text-xs text-muted">
      {{ doNow: "Do now", avoid: "Ease off", seekHelpIf: "Call us if" }[k]} (one per line)
      <textarea
        rows={3}
        className={inputCls + " mt-1 text-ink"}
        value={p[k].join("\n")}
        onChange={(e) => setP({ ...p, [k]: e.target.value.split("\n") })}
      />
    </label>
  );
  return (
    <div className="space-y-3 p-4">
      <input className={inputCls} value={p.title} onChange={(e) => setP({ ...p, title: e.target.value })} />
      <textarea rows={3} className={inputCls} value={p.summary} onChange={(e) => setP({ ...p, summary: e.target.value })} />
      {lines("doNow")}
      {lines("avoid")}
      <div className="space-y-2">
        <div className="text-xs text-muted">Exercises</div>
        {p.exercises.map((ex, i) => (
          <div key={i} className="grid grid-cols-[1fr_10rem_auto] gap-2">
            <input className={inputCls} value={ex.name} onChange={(e) => upd(i, { name: e.target.value })} placeholder="Exercise" />
            <input className={inputCls} value={ex.dosage} onChange={(e) => upd(i, { dosage: e.target.value })} placeholder="Dosage" />
            <button type="button" className="text-xs text-red-700" onClick={() => setP({ ...p, exercises: p.exercises.filter((_, j) => j !== i) })}>
              Remove
            </button>
            <input
              className={inputCls + " col-span-3"}
              value={ex.instructions}
              onChange={(e) => upd(i, { instructions: e.target.value })}
              placeholder="How to do it"
            />
          </div>
        ))}
        <button type="button" className="text-sm underline" onClick={() => setP({ ...p, exercises: [...p.exercises, { name: "", dosage: "", instructions: "" }] })}>
          + Add exercise
        </button>
      </div>
      {lines("seekHelpIf")}
      <textarea rows={2} className={inputCls} value={p.followUp} onChange={(e) => setP({ ...p, followUp: e.target.value })} />
      <Button
        disabled={pending}
        onClick={() =>
          onSave({
            ...p,
            doNow: p.doNow.map((s) => s.trim()).filter(Boolean),
            avoid: p.avoid.map((s) => s.trim()).filter(Boolean),
            seekHelpIf: p.seekHelpIf.map((s) => s.trim()).filter(Boolean),
            exercises: p.exercises.filter((e) => e.name.trim()),
          })
        }
      >
        Save changes
      </Button>
    </div>
  );

  function upd(i: number, patch: Partial<PlanContent["exercises"][number]>) {
    setP({ ...p, exercises: p.exercises.map((e, j) => (j === i ? { ...e, ...patch } : e)) });
  }
}
