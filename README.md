# Orbit Upkeep

**The support assistant that stays correct after launch, and shows its proof.**

**Live demo: https://orbit-upkeep-ganesh.vercel.app**

![Policy change re-test](screenshot-policy-change.png)

Most company chatbots don't fail on launch day. They fail three months later, when the return policy changes on one page but not in the old PDF, and the bot keeps telling customers the wrong thing. Research points the same way: support bots break because of stale, conflicting knowledge and weak handoffs, not mainly because of the AI model.

Orbit Upkeep is built around that problem. The demo runs on a **fictional** Indian ethnic-wear D2C brand, Tulsi & Thread, and its WhatsApp-style assistant, Mia.

## What it does

| Step | What happens |
|---|---|
| **1. Sources with owners** | Every source has an owner, a last-updated date and a review-by date. Expired sources are not used until someone reviews them. An AI check finds places where two sources contradict each other (14-day vs 7-day return window). **Launch is blocked until the team picks the source of truth.** Every quote is verified against the source text on the server, so a made-up conflict is dropped. |
| **2. Test & launch** | 16 saved customer questions (English and Hinglish) run against the approved sources. The team reads the answers and approves them. The approved answers become the baseline. |
| **3. Policy change re-test** | Edit a policy (14 → 10 days) and every saved question runs again against its approved answer. Mia must copy the old answer word for word if it's still correct, so the diff shows only real changes: **3 of 16 changed, 13 unchanged.** Nothing goes live until the owner approves. |
| **4. Ticket replay** | 48 past tickets are replayed against the current sources: resolved, handed off on purpose, or needs a fix (no source covers it). Includes a per-topic breakdown, a top-fixes list and an editable savings estimate. |
| **5. Handoff with context** | In the live chat, Mia hands off when a customer is angry, reports a damaged item, wants a refund processed or has a delayed order. The agent gets a summary, the customer's words, the reason, the sources checked and the mood. |
| **Audit log** | Every decision, approval and handoff is logged with the time. |

Mia also does read-only order lookups (simulated Shopify orders), replies in the customer's language (Hinglish gets Hinglish), does date maths ("delivered 1 Dec → last return date 15 Dec") and refuses prompt-injection attempts.

![Source conflicts](screenshot-sources.png)
![Ticket replay](screenshot-replay.png)

## Evals

`evals/run.js` runs 22 checks against the real endpoints: both planted conflicts found, correct facts, date maths, the Hinglish reply, the expired source not used, gaps flagged instead of guessed, handoffs with sentiment, prompt injection refused, and the policy change flagging exactly the 3 affected answers.

```
22/22 checks passed   (3 runs in a row, on gemini-flash-lite)
```

## Stack

- Static HTML/CSS/JS frontend (no framework), with state saved in the browser
- Vercel serverless functions: `/api/answer` (chat and batch) and `/api/conflicts`
- Google Gemini with JSON schema output, fallback to a lighter model, retries and timeouts
- The whole knowledge base fits in the prompt, so no vector search is needed at this size. My [support chatbot project](https://github.com/ganeshuppula02/ai-support-chatbot) shows the RAG version.

## Run locally

```bash
GEMINI_API_KEY=your_key node dev-server.js
```

Then open http://localhost:3000. To run the evals:

```bash
GEMINI_API_KEY=your_key node evals/run.js
```

## What's simulated

The brand, its sources, tickets and orders are made up. Shopify, Google Docs and WhatsApp connections are simulated, while answers, conflict checks, re-tests and replays are generated live. The idea and the market research behind it (competitors, pricing, risks, validation plan) are in my research brief. Version 1 deliberately leaves out autonomous refunds and any "zero hallucinations" claim.

---
Built by Ganesh Uppula.
