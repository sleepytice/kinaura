import type { IntakeFacts, PlanContent } from "@/lib/types";
import { EMPTY_FACTS, type KinaContext, type KinaEngine, type TranscriptLine, type IntakeTurn, type PlanDraft } from "./engine";

/**
 * Scripted Kina for demos and tests when no ANTHROPIC_API_KEY is set.
 * It follows the same contract as ClaudeKina so the whole pathway runs end to end.
 */
const AREAS = [
  "lower back", "back", "neck", "shoulder", "knee", "hip", "ankle", "foot", "elbow", "wrist", "hamstring", "calf", "achilles",
];
const SAFETY_Q = "numbness, pins and needles, weakness, fever, or any change to your bladder or bowel";

function lastPatientText(t: TranscriptLine[]): string {
  return [...t].reverse().find((l) => l.from === "patient")?.text ?? "";
}

function extract(text: string, f: IntakeFacts, askedSafety: boolean): IntakeFacts {
  const s = text.toLowerCase();
  const out = { ...f };
  if (!out.bodyArea) {
    const area = AREAS.find((a) => s.includes(a));
    if (area) {
      const side = /\bleft\b/.test(s) ? "left " : /\bright\b/.test(s) ? "right " : "";
      out.bodyArea = side + area;
    }
  }
  const pain = s.match(/(\d{1,2})\s*(\/|out of)\s*10/) ?? s.match(/(?:pain|it'?s)\s*(?:is|about|around)?\s*(?:a\s*)?(\d{1,2})\b/);
  if (pain && out.painScore == null) out.painScore = Math.min(10, Number(pain[1]));
  if (!out.onset) {
    const on = s.match(/(yesterday|this morning|last night|today|on the weekend|(\d+|a few|couple of) (days?|weeks?) ago|since [a-z]+)/);
    if (on) out.onset = on[0];
  }
  if (!out.mechanism) {
    const m = s.match(/(after|from|when) ([a-z ]{3,40}?)(\.|,|$| and)/);
    if (m) out.mechanism = m[0].replace(/[.,]$/, "");
  }
  if (!out.functionalImpact) {
    const im = s.match(/(can'?t|cannot|struggling to|hard to|hurts to) [a-z ]{3,40}/);
    if (im) out.functionalImpact = im[0];
    else if (/\b(stairs|sleep|work|walking|sitting)\b/.test(s) && /(hurt|sore|pain|ache|wak)/.test(s)) out.functionalImpact = text.slice(0, 120);
  }
  if (out.relatedToPreviousCondition == null && /(same|again|flar|playing up)/.test(s)) out.relatedToPreviousCondition = true;
  if (askedSafety && !out.safetyScreenDone) {
    out.safetyScreenDone = true;
    out.safetyScreenAnswer = text.slice(0, 200);
  }
  return out;
}

export class MockKina implements KinaEngine {
  readonly mode = "mock" as const;

  async intakeTurn(ctx: KinaContext, transcript: TranscriptLine[], known: IntakeFacts | null): Promise<IntakeTurn> {
    const kinaTurns = transcript.filter((l) => l.from === "kina");
    const lastKina = kinaTurns.at(-1)?.text ?? "";
    const askedSafety = lastKina.includes("numbness, pins and needles");
    const facts = extract(lastPatientText(transcript), known ?? EMPTY_FACTS, askedSafety);
    const name = ctx.patientFirstName ? ` ${ctx.patientFirstName}` : "";
    const intro = kinaTurns.length === 0 ? `Hi${name}, it's Kina, ${ctx.brandName}'s AI assistant. A physio checks everything before you get a plan. ` : "";
    const title = facts.bodyArea ? `${facts.bodyArea[0].toUpperCase()}${facts.bodyArea.slice(1)} flare-up` : "New flare-up";
    const base = { facts, urgency: "routine" as const, redFlagConcern: null, title };

    if (!ctx.knownPatient && kinaTurns.length === 0)
      return { ...base, intakeComplete: false, reply: `${intro}So we can find your file, what's your full name and date of birth? And what's playing up?` };
    if (!facts.bodyArea) return { ...base, intakeComplete: false, reply: `${intro}Sorry to hear it. What's playing up, and where exactly is the pain?` };
    if (!facts.onset || facts.painScore == null)
      return {
        ...base,
        intakeComplete: false,
        reply: `${intro}Sorry to hear your ${facts.bodyArea} is playing up. When did it start, and how bad is it out of 10 right now?`,
      };
    if (!facts.functionalImpact)
      return { ...base, intakeComplete: false, reply: `${intro}Thanks. What is it stopping you from doing at the moment (work, sleep, stairs, exercise)?` };
    if (!facts.safetyScreenDone)
      return {
        ...base,
        intakeComplete: false,
        reply: `${intro}Got it. One safety check: any ${SAFETY_Q}?`,
      };
    return {
      ...base,
      urgency: facts.painScore >= 8 ? "soon" : "routine",
      intakeComplete: true,
      reply: `Thanks${name}, that's everything I need. A physio will look over this and send you a plan ${ctx.teamNext}. In the meantime, ease off whatever aggravates it and keep gently moving within comfort.`,
    };
  }

  async draftPlan(ctx: KinaContext, _t: TranscriptLine[], f: IntakeFacts): Promise<PlanDraft> {
    const area = f.bodyArea ?? "the affected area";
    const lastNote = ctx.history?.treatmentNotes[0];
    const plan: PlanContent = {
      title: `Settling your ${area} flare-up`,
      summary: `Flare-ups like this are common and usually settle within a week or two with the right load. For the next few days we'll calm things down, then build back up. Your physio has checked this plan.`,
      doNow: [
        "Keep moving gently within comfort; short walks are good",
        "Ice or heat for 15 minutes, whichever feels better, 2 to 3 times a day",
        "Keep pain during activity to 3/10 or less",
      ],
      avoid: [
        f.functionalImpact ? `Pushing through anything that brings pain above 3/10 (you mentioned: ${f.functionalImpact})` : "Pushing through sharp pain",
        "Long periods in one position; change position every 30 minutes",
      ],
      exercises: [
        { name: `Gentle ${area} range of motion`, dosage: "10 slow reps, 3 times a day", instructions: "Move through the range that's comfortable. Stop short of sharp pain." },
        { name: "Isometric hold", dosage: "5 x 30 second holds, twice a day", instructions: "Gently tense the muscles around the area without moving. Should feel easy, around 30% effort." },
      ],
      seekHelpIf: ["Pain is getting worse each day, not better", "New numbness, pins and needles or weakness", "Fever, or the area is hot, red and swollen", "Any change to bladder or bowel control: call 000"],
      followUp: "We'll check in by text in a few days, and you'll have a review appointment with your physio.",
    };
    const report = [
      `**${area[0].toUpperCase() + area.slice(1)} flare-up**${f.onset ? `, started ${f.onset}` : ""}${f.mechanism ? ` (${f.mechanism})` : ""}.`,
      `- Pain: ${f.painScore ?? "?"}/10. Limits: ${f.functionalImpact ?? "not stated"}.`,
      `- Safety screen: ${f.safetyScreenAnswer ?? "not answered"}.`,
      lastNote ? `- Last note (${lastNote.date.slice(0, 10)}, ${lastNote.practitionerName}): ${lastNote.text.slice(0, 160)}` : "- No previous notes found.",
      `- Kina's read: likely a load-related flare of a known issue; no red flags reported. Suggest review within ${f.painScore && f.painScore >= 7 ? 3 : 7} days.`,
      `\n_Drafted by Kina (mock mode). Check exercises match what they were last given._`,
    ].join("\n");
    return { report, plan, reviewWithinDays: f.painScore && f.painScore >= 7 ? 3 : 7 };
  }

  async revisePlan(_ctx: KinaContext, plan: PlanContent, _r: string, instruction: string) {
    const next = structuredClone(plan);
    const s = instruction.toLowerCase();
    const remove = s.match(/(?:remove|drop|delete) (?:the )?(.+?)(?: exercise)?$/);
    if (remove) {
      next.exercises = next.exercises.filter((e) => !e.name.toLowerCase().includes(remove[1].trim()));
      return { plan: next, reply: `Removed "${remove[1].trim()}" from the exercises.` };
    }
    const add = s.match(/^add (.+)/);
    if (add) {
      next.exercises.push({ name: add[1][0].toUpperCase() + add[1].slice(1), dosage: "As discussed in clinic", instructions: "Do as your physio showed you." });
      return { plan: next, reply: `Added "${add[1]}" to the exercises.` };
    }
    next.doNow.push(instruction);
    return { plan: next, reply: `Added that to "Do now". (Mock Kina only handles simple edits; connect Claude for full rewrites.)` };
  }

  async checkIn(ctx: KinaContext, _p: string, reply: string) {
    const s = reply.toLowerCase();
    const response = /worse|bad|not good|more pain|terrible/.test(s)
      ? "worse"
      : /better|good|great|improv|easing|settl/.test(s)
        ? "better"
        : /same|no change|not much|about the same/.test(s)
          ? "same"
          : "unclear";
    const text = {
      better: "Great to hear. Keep going with your plan and we'll see you at your review.",
      same: `Thanks for letting us know. I've asked your physio to take a look and they'll be in touch ${ctx.teamNext}.`,
      worse: `Sorry it's not settling. I've flagged this with your physio and they'll contact you ${ctx.teamNext}. If it gets much worse, call 000.`,
      unclear: "Thanks! Would you say it's better, about the same, or worse than when you first got in touch?",
    }[response];
    return { response, reply: text } as const;
  }
}
