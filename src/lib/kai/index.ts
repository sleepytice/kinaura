import { config } from "@/lib/config";
import { ClaudeKai } from "./claude";
import { MockKai } from "./mock";
import type { KaiEngine } from "./engine";

export * from "./engine";
export { screenRedFlags, EMERGENCY_REPLY, URGENT_REPLY } from "./redflags";

let override: KaiEngine | null = null;
/** Tests can inject an engine. */
export function setKaiForTests(k: KaiEngine | null) {
  override = k;
}

export function getKai(): KaiEngine {
  if (override) return override;
  return config.kaiMode === "live" ? new ClaudeKai() : new MockKai();
}
