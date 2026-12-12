import React from "react";

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-line bg-white ${className}`}>{children}</div>;
}

const STATUS: Record<string, [string, string]> = {
  intake: ["Kina is talking", "bg-sky-50 text-sky-800"],
  awaiting_review: ["Ready to approve", "bg-amber-50 text-amber-900"],
  escalated: ["Call patient", "bg-red-50 text-red-800"],
  plan_sent: ["Plan sent", "bg-emerald-50 text-emerald-800"],
  booked: ["Booked", "bg-emerald-50 text-emerald-800"],
  monitoring: ["Check-in sent", "bg-violet-50 text-violet-800"],
  needs_attention: ["Needs you", "bg-orange-50 text-orange-800"],
  closed: ["Closed", "bg-stone-100 text-stone-600"],
};

export function StatusPill({ status }: { status: string }) {
  const [label, cls] = STATUS[status] ?? [status, "bg-stone-100"];
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${cls}`}>{label}</span>;
}

export function UrgencyDot({ urgency }: { urgency: string }) {
  const cls = { routine: "bg-sage", soon: "bg-amber", urgent: "bg-coral", emergency: "bg-red-600" }[urgency] ?? "bg-stone-300";
  return <span title={urgency} className={`inline-block h-2.5 w-2.5 rounded-full ${cls}`} />;
}

export function Button({
  children,
  variant = "primary",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" }) {
  const v = {
    primary: "bg-ink text-white hover:bg-black disabled:bg-stone-400",
    ghost: "border border-line bg-white hover:bg-stone-50",
    danger: "bg-red-600 text-white hover:bg-red-700",
  }[variant];
  return (
    <button {...props} className={`whitespace-nowrap rounded-xl px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed ${v} ${className}`}>
      {children}
    </button>
  );
}

export const inputCls = "w-full rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none focus:border-ink";

export const CHANNEL_LABEL: Record<string, string> = {
  sms: "SMS",
  whatsapp: "WhatsApp",
  email: "Email",
  voice: "Call",
  note: "Reception note",
};
