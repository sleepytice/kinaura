/** Central place to read environment config, so adapters can be swapped without code changes. */
export type Mode = "mock" | "live";

function mode(name: string): Mode {
  return process.env[name] === "live" ? "live" : "mock";
}

export const config = {
  get appUrl() {
    const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    return (process.env.APP_URL || (vercel ? `https://${vercel}` : "http://localhost:3000")).replace(/\/$/, "");
  },
  get pmsMode() {
    return mode("PMS_MODE");
  },
  get messagingMode() {
    return mode("MESSAGING_MODE");
  },
  get emailMode() {
    return mode("EMAIL_MODE");
  },
  get kinaMode(): Mode {
    return process.env.ANTHROPIC_API_KEY ? "live" : "mock";
  },
  get kinaModel() {
    return process.env.KINA_MODEL || process.env.KAI_MODEL || "claude-opus-5-5";
  },
  get sessionSecret() {
    const s = process.env.SESSION_SECRET;
    if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set (32+ chars)");
    return s;
  },
};
