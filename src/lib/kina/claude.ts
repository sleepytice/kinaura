import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod/v4";
import { config } from "@/lib/config";
import type { IntakeFacts, PlanContent } from "@/lib/types";
import {
  CheckInSchema,
  IntakeTurnSchema,
  PlanDraftSchema,
  PlanRevisionSchema,
  type KinaContext,
  type KinaEngine,
  type TranscriptLine,
} from "./engine";
import { CHECKIN_SYSTEM, KINA_SYSTEM, PLAN_SYSTEM, REVISE_SYSTEM, renderContext, renderFacts, renderTranscript } from "./prompts";

export class KinaRefusalError extends Error {}

/** Kina on Claude. Each step is one structured-output call; the workflow is driven by code, not the model. */
export class ClaudeKina implements KinaEngine {
  readonly mode = "live" as const;
  private client = new Anthropic();

  private async run<S extends z.ZodType>(
    system: string,
    user: string,
    schema: S,
    effort: "low" | "medium" | "high",
  ): Promise<z.infer<S>> {
    const res = await this.client.beta.messages.parse({
      model: config.kinaModel,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: user }],
      output_config: { effort, format: betaZodOutputFormat(schema) },
    });
    if (res.stop_reason === "refusal") throw new KinaRefusalError("Kina declined to answer");
    if (!res.parsed_output) throw new Error(`Kina returned no parsable output (stop_reason=${res.stop_reason})`);
    return res.parsed_output as z.infer<S>;
  }

  intakeTurn(ctx: KinaContext, transcript: TranscriptLine[], known: IntakeFacts | null) {
    return this.run(
      KINA_SYSTEM,
      `${renderContext(ctx)}\n\nFacts gathered so far: ${renderFacts(known)}\n\nConversation so far (latest last):\n${renderTranscript(transcript)}\n\nWrite Kina's next message and update the facts.`,
      IntakeTurnSchema,
      "low",
    );
  }

  draftPlan(ctx: KinaContext, transcript: TranscriptLine[], facts: IntakeFacts) {
    return this.run(
      PLAN_SYSTEM,
      `${renderContext(ctx)}\n\nIntake facts: ${renderFacts(facts)}\n\nConversation:\n${renderTranscript(transcript)}\n\nDraft the physio briefing and the patient's interim plan.`,
      PlanDraftSchema,
      "medium",
    );
  }

  revisePlan(ctx: KinaContext, plan: PlanContent, report: string, instruction: string, reviewChat: { role: string; body: string }[]) {
    return this.run(
      REVISE_SYSTEM,
      `${renderContext(ctx)}\n\nBriefing:\n${report}\n\nCurrent plan (JSON):\n${JSON.stringify(plan)}\n\nEarlier review chat:\n${reviewChat
        .map((m) => `${m.role}: ${m.body}`)
        .join("\n") || "none"}\n\nPhysio's instruction: ${instruction}`,
      PlanRevisionSchema,
      "low",
    );
  }

  checkIn(ctx: KinaContext, planTitle: string, patientReply: string) {
    return this.run(
      CHECKIN_SYSTEM,
      `${renderContext(ctx)}\n\nTheir plan: ${planTitle}\n\nPatient's reply to "How are you going?": ${patientReply}`,
      CheckInSchema,
      "low",
    );
  }
}
