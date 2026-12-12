import { z } from "zod/v4";
import { IntakeFactsSchema, PlanContentSchema, type IntakeFacts, type PlanContent } from "@/lib/types";
import type { PmsHistory } from "@/lib/adapters/pms";

export const IntakeTurnSchema = z.object({
  reply: z
    .string()
    .describe("The next message to the patient. SMS-length (under 320 characters), warm, plain English, at most one or two questions."),
  facts: IntakeFactsSchema.describe("Everything known so far, merging earlier facts with this message"),
  intakeComplete: z
    .boolean()
    .describe("True when there is enough for a physio to approve a plan: body area, onset, pain score, functional impact, and the safety screen answered"),
  urgency: z.enum(["routine", "soon", "urgent", "emergency"]),
  redFlagConcern: z.string().nullable().describe("Any red-flag concern in plain words, or null"),
  title: z.string().describe("Short case title for staff, e.g. 'Right knee flare-up after running'"),
});
export type IntakeTurn = z.infer<typeof IntakeTurnSchema>;

export const PlanDraftSchema = z.object({
  report: z
    .string()
    .describe("Briefing for the physio in short markdown: what happened, relevant history, Kina's read, what's missing or uncertain, suggested review timing. Under 200 words."),
  plan: PlanContentSchema,
  reviewWithinDays: z.number().int().min(0).max(28).describe("How soon the patient should be seen in person"),
});
export type PlanDraft = z.infer<typeof PlanDraftSchema>;

export const PlanRevisionSchema = z.object({
  reply: z.string().describe("One or two sentences back to the physio saying what changed"),
  plan: PlanContentSchema,
});
export type PlanRevision = z.infer<typeof PlanRevisionSchema>;

export const CheckInSchema = z.object({
  response: z.enum(["better", "same", "worse", "unclear"]),
  reply: z.string().describe("Short SMS back to the patient"),
});
export type CheckInResult = z.infer<typeof CheckInSchema>;

export interface KinaContext {
  brandName: string;
  patientFirstName: string | null;
  knownPatient: boolean;
  history: PmsHistory | null;
  now: string; // human-readable local time at the clinic
  clinicHours: string; // "Mon–Fri 8 am to 6 pm; Sat 8 am to 1 pm; Sun closed"
  teamOpenNow: boolean;
  teamNext: string; // when a person can next act: "today", "tomorrow (Monday) from 8 am", ...
}

export interface TranscriptLine {
  from: "patient" | "kina" | "staff";
  channel: string;
  text: string;
}

export interface KinaEngine {
  readonly mode: "live" | "mock";
  intakeTurn(ctx: KinaContext, transcript: TranscriptLine[], known: IntakeFacts | null): Promise<IntakeTurn>;
  draftPlan(ctx: KinaContext, transcript: TranscriptLine[], facts: IntakeFacts): Promise<PlanDraft>;
  revisePlan(ctx: KinaContext, plan: PlanContent, report: string, instruction: string, reviewChat: { role: string; body: string }[]): Promise<PlanRevision>;
  checkIn(ctx: KinaContext, planTitle: string, patientReply: string): Promise<CheckInResult>;
}

export const EMPTY_FACTS: IntakeFacts = {
  bodyArea: null,
  onset: null,
  mechanism: null,
  painScore: null,
  aggravating: null,
  easing: null,
  functionalImpact: null,
  relatedToPreviousCondition: null,
  safetyScreenDone: false,
  safetyScreenAnswer: null,
};
