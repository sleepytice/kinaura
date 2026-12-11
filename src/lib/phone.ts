/** Normalise Australian phone numbers to E.164 (+61...). Leaves other international numbers alone. */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.replace(/^whatsapp:/i, "").replace(/[^\d+]/g, "");
  if (!s) return null;
  if (s.startsWith("+")) return s;
  if (s.startsWith("61")) return "+" + s;
  if (s.startsWith("0")) return "+61" + s.slice(1);
  if (s.length === 9 && s.startsWith("4")) return "+61" + s;
  return "+" + s;
}

export function normalizeEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const m = raw.match(/<([^>]+)>/);
  return (m ? m[1] : raw).trim().toLowerCase() || null;
}

export function displayPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  if (e164.startsWith("+614") && e164.length === 12) {
    const n = "0" + e164.slice(3);
    return `${n.slice(0, 4)} ${n.slice(4, 7)} ${n.slice(7)}`;
  }
  if (/^\+61[2378]\d{8}$/.test(e164)) {
    const n = "0" + e164.slice(3);
    return `${n.slice(0, 2)} ${n.slice(2, 6)} ${n.slice(6)}`;
  }
  return e164;
}
