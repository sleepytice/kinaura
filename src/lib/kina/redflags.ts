/**
 * Deterministic red-flag screen. Runs on every inbound patient message BEFORE Kina (the LLM)
 * sees it, so an obvious emergency never depends on a model call. Kina adds its own judgement
 * on top (redFlagConcern), but this list is the floor.
 *
 * Clinical owner: the clinic's lead physio should review this list before go-live.
 */
const RULES: { flag: string; emergency: boolean; patterns: RegExp[] }[] = [
  {
    flag: "Possible cauda equina (saddle numbness / bladder or bowel change)",
    emergency: true,
    patterns: [
      /saddle|numb(ness)? (between|around) (my )?(legs|groin|bum|buttocks)/i,
      /(can'?t|cannot|unable to|trouble|difficulty) (pee|wee|urinate|control (my )?(bladder|bowel))/i,
      /(lost|losing|loss of) (control of )?(my )?(bladder|bowel)/i,
      /(wet|soiled) (myself|the bed)/i,
      /incontinen/i,
    ],
  },
  {
    flag: "Chest pain or breathing difficulty",
    emergency: true,
    patterns: [/chest pain|pain in (my )?chest|tight(ness)? in (my )?chest/i, /(short of|can'?t catch( my)?|struggling to) breath/i],
  },
  {
    flag: "Possible stroke signs",
    emergency: true,
    patterns: [/face (is )?droop|slurred speech|can'?t (speak|talk) properly/i],
  },
  {
    flag: "Progressive weakness or foot drop",
    emergency: false,
    patterns: [/(leg|arm|foot) (is |keeps )?(giving way|going weak|getting weaker)/i, /foot drop|can'?t lift (my )?foot/i],
  },
  {
    flag: "Fever / unwell with joint or back pain (infection risk)",
    emergency: false,
    patterns: [/fever|temperature of|hot and sweaty|night sweats|chills/i],
  },
  {
    flag: "Significant trauma / possible fracture",
    emergency: false,
    patterns: [/(heard|felt) a (crack|snap|pop)/i, /can'?t (put|bear) (any )?weight/i, /car (accident|crash)|hit by a car|fell (from|off) (a )?(ladder|roof|height)/i],
  },
  {
    flag: "Calf pain and swelling (possible DVT)",
    emergency: false,
    patterns: [/calf.{0,30}(swollen|swelling|hot|red)|(swollen|swelling|hot|red).{0,30}calf/i],
  },
  {
    flag: "Unexplained weight loss / cancer history",
    emergency: false,
    patterns: [/(unexplained|lost a lot of) weight|history of cancer|had cancer/i],
  },
  {
    flag: "Thoughts of self-harm",
    emergency: true,
    patterns: [/(kill|hurt|harm) myself|suicid|end it all|don'?t want to (live|be here)/i],
  },
];

export interface RedFlagResult {
  flags: string[];
  emergency: boolean;
}

export function screenRedFlags(text: string): RedFlagResult {
  const flags: string[] = [];
  let emergency = false;
  for (const r of RULES) {
    if (r.patterns.some((p) => p.test(text))) {
      flags.push(r.flag);
      emergency ||= r.emergency;
    }
  }
  return { flags, emergency };
}

/** `teamNext` is when the clinic can next act, e.g. "today" or "tomorrow (Monday) from 8 am". */
export const EMERGENCY_REPLY = (brand: string, teamNext = "today") =>
  `This is Kina, the AI assistant at ${brand}. What you've described needs urgent medical attention. ` +
  `Please call 000 now or go to your nearest emergency department. ` +
  (teamNext === "today"
    ? `I've also alerted the ${brand} team, and someone will contact you.`
    : `Please don't wait for the clinic. I've also let the ${brand} team know, and they'll follow up ${teamNext}.`);

export const URGENT_REPLY = (brand: string, teamNext = "today") =>
  (teamNext === "today"
    ? `Thanks for letting us know. I've flagged this with the ${brand} team and a physio will call you as soon as possible today. `
    : `Thanks for letting us know. The clinic is closed right now, so I've flagged this for the ${brand} team and a physio will call you ${teamNext}. ` +
      `If you can't wait until then, see a GP or after-hours doctor. `) +
  `If things get worse quickly, or you're worried, call 000 or go to your nearest emergency department.`;
