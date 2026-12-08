// POST /api/answer
// mode "chat":  { message, history:[{role,text}], sources, decisions }        -> one answer
// mode "batch": { items:[{id, q, prev?}], sources, decisions }               -> { items:[...] }
//   "prev" is the last approved answer. When the sources still support it, Mia must return it unchanged,
//   so a re-test after a policy change shows only the answers that really changed.
import { generate } from "./_gemini.js";
import { readKnowledge, knowledgeBlock, ordersBlock, rules, ONE_SCHEMA, BATCH_SCHEMA, s } from "./_mia.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST", code: "server" });
  const origin = req.headers.origin, host = req.headers.host;
  if (origin && host && new URL(origin).host !== host) return res.status(403).json({ error: "Forbidden", code: "server" });

  const b = req.body || {};
  const kb = knowledgeBlock(readKnowledge(b));
  try {
    if (b.mode === "chat") {
      const message = s(b.message, 800).trim();
      if (!message) return res.status(400).json({ error: "Empty message", code: "server" });
      const history = (Array.isArray(b.history) ? b.history : []).slice(-8)
        .map(h => `${h.role === "mia" ? "Mia" : "Customer"}: ${s(h.text, 400)}`).join("\n") || "(no earlier messages)";
      const prompt = `${kb}\n\n${ordersBlock(history + "\n" + message)}\n\nEARLIER IN THIS CHAT:\n${history}\n\nCUSTOMER MESSAGE (id "c1"):\n${message}`;
      const out = await generate({
        systemInstruction: { parts: [{ text: rules() }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, responseMimeType: "application/json", responseSchema: ONE_SCHEMA },
      });
      return res.status(200).json({ ...JSON.parse(out.text), model: out.model });
    }

    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 20)
      .map(x => ({ id: s(x.id, 20), q: s(x.q, 500), prev: x.prev ? s(x.prev, 600) : "" })).filter(x => x.id && x.q);
    if (!items.length) return res.status(400).json({ error: "No questions", code: "server" });
    const list = items.map(x => `<message id="${x.id}">\n${x.q}\n${ordersBlock(x.q)}` +
      (x.prev ? `\nPREVIOUS APPROVED ANSWER: ${x.prev}` : "") + `\n</message>`).join("\n\n");
    const prevRule = items.some(x => x.prev)
      ? `\n\nSome messages have a PREVIOUS APPROVED ANSWER. If that answer is still fully correct under the current sources and decisions, copy it exactly, word for word, with the same status, and set "changed" to false. Only if a fact in it is now wrong or missing, write a corrected answer and set "changed" to true.`
      : "";
    const out = await generate({
      systemInstruction: { parts: [{ text: rules() + prevRule }] },
      contents: [{ role: "user", parts: [{ text: `${kb}\n\nAnswer each customer message separately, as if it were the first message in its own chat. Return one item per message, with the same id.\n\n${list}` }] }],
      generationConfig: { temperature: 0.1, responseMimeType: "application/json", responseSchema: BATCH_SCHEMA },
    });
    const parsed = JSON.parse(out.text);
    return res.status(200).json({ items: parsed.items || [], model: out.model });
  } catch (e) {
    const code = e.code || (e instanceof SyntaxError ? "invalid_json" : "server");
    return res.status(code === "rate_limited" ? 429 : 500).json({ error: e.message, code });
  }
}
