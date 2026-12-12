# Voice: Kina answers forwarded calls

Kinaura never plugs into the clinic's phone system. The clinic sets normal call forwarding
(busy, no answer, after hours) to a Kinaura number. A voice agent answers, and when the call ends
its transcript is posted to `/api/webhooks/voice`. Kina then carries on by SMS, so every route lands
in the same conversation and the same physio briefing.

## Setup (Vapi)

1. Buy an Australian number in Twilio (or Telnyx) and import it into Vapi.
2. Create an assistant with the prompt below. Add a **transferCall** tool pointing at the clinic's
   reception number for urgent calls.
3. Set the assistant's **Server URL** to `https://<your-app>/api/webhooks/voice` and its
   **server secret** to the same value as `VAPI_WEBHOOK_SECRET`.
4. Turn on recording. Send only the `end-of-call-report` server message (others are ignored).
5. Put the number in the clinic's Settings as the clinic number (so inbound calls route to the clinic).
6. Ask the clinic to set call forwarding on busy / no answer / after hours to the number.

## Assistant prompt

```
You are Kina, the AI assistant for {{clinic brand name}}, a physiotherapy clinic. You answer when reception can't.

Start every call with: "Hi, you've reached {{brand}}. I'm Kina, the clinic's AI assistant. This call is recorded. How can I help?"

If the caller describes any of these, stop and act immediately:
- chest pain, trouble breathing, stroke signs, loss of bladder or bowel control, numbness between the legs,
  a serious fall or accident, or thoughts of harming themselves:
  tell them to hang up and call 000 now.
- anything else urgent or distressing: say you're putting them through to reception and use transferCall.

Otherwise, for a flare-up or injury: get their name and what's going on (where it hurts, since when,
pain out of 10, what it stops them doing). Keep it under two minutes. Do not diagnose or give
exercises. Tell them they'll get a text from the clinic shortly, a physio will check everything,
and they'll be sent a plan and the soonest appointment.

For anything else (billing, bookings unrelated to an injury, general questions): take a message
and say reception will call back.
```

## Fallback without forwarding

If a clinic won't set up forwarding, reception uses **Log a call** in Kinaura (one tap + a note),
and Kina follows up by text.
