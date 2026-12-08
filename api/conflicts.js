// POST /api/conflicts  { sources }  -> { conflicts:[{topic, a:{source, quote}, b:{source, quote}}] }
// Finds places where two sources give a customer different answers. Every quote is checked against the
// source text on the server, so a conflict the model made up is dropped.
import { generate } from "./_gemini.js";
import { readKnowledge } from "./_mia.js";

const SCHEMA = {
  type: "OBJECT",
  properties: { conflicts: { type: "ARRAY", items: { type: "OBJECT", properties: {
    topic: { type: "STRING" },
    a_source: { type: "STRING" }, a_quote: { type: "STRING" },
    b_source: { type: "STRING" }, b_quote: { type: "STRING" },
  }, required: ["topic", "a_source", "a_quote", "b_source", "b_quote"] } } },
  required: ["conflicts"],
};

const norm = t => String(t).toLowerCase().replace(/[“”"']/g, "").replace(/\s+/g, " ").trim();

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST", code: "server" });
  const origin = req.headers.origin, host = req.headers.host;
  if (origin && host && new URL(origin).host !== host) return res.status(403).json({ error: "Forbidden", code: "server" });

  const { sources } = readKnowledge(req.body || {});
  if (sources.length < 2) return res.status(200).json({ conflicts: [] });
  const text = sources.map(x => `<source id="${x.id}" title="${x.title}">\n${x.text}\n</source>`).join("\n\n");
  try {
    const out = await generate({
      contents: [{ role: "user", parts: [{ text: `You check a company's support knowledge before its chatbot goes live.
Find every place where two different sources would give a customer DIFFERENT answers to the same question: different numbers of days, fees, limits, timelines, methods or eligibility.
Only real contradictions about the same thing. Not: one source having extra detail the other lacks, or different topics.
For each, give a short topic (like "Return window"), the two source ids, and an exact quote from each source copied word for word (one sentence or less).

${text}` }] }],
      generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: SCHEMA },
    });
    const ids = new Map(sources.map(x => [x.id, norm(x.text)]));
    const conflicts = (JSON.parse(out.text).conflicts || [])
      .filter(c => c.a_source !== c.b_source && ids.has(c.a_source) && ids.has(c.b_source))
      .filter(c => ids.get(c.a_source).includes(norm(c.a_quote).replace(/\.$/, "")) && ids.get(c.b_source).includes(norm(c.b_quote).replace(/\.$/, "")))
      .map(c => ({ topic: c.topic, a: { source: c.a_source, quote: c.a_quote }, b: { source: c.b_source, quote: c.b_quote } }));
    return res.status(200).json({ conflicts, model: out.model });
  } catch (e) {
    const code = e.code || (e instanceof SyntaxError ? "invalid_json" : "server");
    return res.status(code === "rate_limited" ? 429 : 500).json({ error: e.message, code });
  }
}
