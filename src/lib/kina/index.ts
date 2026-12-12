import { config } from "@/lib/config";
import { ClaudeKina } from "./claude";
import { MockKina } from "./mock";
import type { KinaEngine } from "./engine";

export * from "./engine";
export { screenRedFlags, EMERGENCY_REPLY, URGENT_REPLY } from "./redflags";

let override: KinaEngine | null = null;
/** Tests can inject an engine. */
export function setKinaForTests(k: KinaEngine | null) {
  override = k;
}

export function getKina(): KinaEngine {
  if (override) return override;
  return config.kinaMode === "live" ? new ClaudeKina() : new MockKina();
}
