import { z } from "zod/v4";

/** What Kina has learned about the flare-up so far. Every field is optional until asked. */
export const IntakeFactsSchema = z.object({
  bodyArea: z.string().nullable().describe("Body part affected, e.g. 'right knee', 'lower back'"),
  onset: z.string().nullable().describe("When it started or flared, in the patient's words"),
  mechanism: z.string().nullable().describe("What triggered it, if known"),
  painScore: z.number().int().min(0).max(10).nullable().describe("Pain out of 10 right now"),
  aggravating: z.string().nullable(),
  easing: z.string().nullable(),
  functionalImpact: z.string().nullable().describe("What they can't do (work, sleep, stairs, sport)"),
  relatedToPreviousCondition: z.boolean().nullable().describe("Same problem they were treated for before?"),
  safetyScreenDone: z.boolean().describe("True once the patient has answered the red-flag screen"),
  safetyScreenAnswer: z.string().nullable(),
});
export type IntakeFacts = z.infer<typeof IntakeFactsSchema>;

export const ExerciseSchema = z.object({
  name: z.string(),
  dosage: z.string().describe("e.g. '3 x 10, twice a day'"),
  instructions: z.string(),
});

/** The plan the patient receives after physio approval. */
export const PlanContentSchema = z.object({
  title: z.string().describe("Short plain title, e.g. 'Settling your right knee flare-up'"),
  summary: z.string().describe("2-3 sentences to the patient in plain English, warm, no jargon"),
  doNow: z.array(z.string()).describe("Things to do over the next few days"),
  avoid: z.array(z.string()).describe("Things to ease off or avoid for now"),
  exercises: z.array(ExerciseSchema),
  seekHelpIf: z.array(z.string()).describe("Warning signs that mean call the clinic, or 000"),
  followUp: z.string().describe("What happens next: review appointment, check-in"),
});
export type PlanContent = z.infer<typeof PlanContentSchema>;

export const SlotRefSchema = z.object({
  practitionerExternalId: z.string(),
  practitionerName: z.string(),
  locationExternalId: z.string(),
  locationName: z.string(),
  start: z.string(), // ISO
  durationMins: z.number(),
});
export type SlotRef = z.infer<typeof SlotRefSchema>;

export type Channel = "sms" | "whatsapp" | "email" | "voice" | "note";
export type Urgency = "routine" | "soon" | "urgent" | "emergency";
