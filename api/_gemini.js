// Calls Gemini with retries, falling back to a lighter model when the main one is busy.
const PRIMARY = process.env.GEMINI_MODEL || "gemini-flash-latest";
const FALLBACK = process.env.GEMINI_FALLBACK_MODEL || "gemini-flash-lite-latest";

async function callOnce(model, body, ms) {
  let r;
  try {
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(ms),
  });
  } catch (e) {
    return { ok: false, status: 504, msg: "timed out after " + ms + "ms" };
  }
  if (r.ok) {
    const data = await r.json();
    const text = data?.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text || "").join("") || "";
    return { ok: true, text, model };
  }
  let msg = await r.text();
  try { msg = JSON.parse(msg).error.message; } catch {}
  return { ok: false, status: r.status, msg: String(msg).slice(0, 160) };
}

// tier "quick" goes straight to the lighter model, like the production "Fast" option.
export async function generate(body, tier = "default") {
  if (!process.env.GEMINI_API_KEY) throw Object.assign(new Error("Server is missing GEMINI_API_KEY"), { code: "server" });
  const models = tier === "quick" ? [FALLBACK] : [PRIMARY, FALLBACK];
  // Whole request must finish inside Vercel's function limit, so keep a 50s budget.
  const deadline = Date.now() + 50000;
  let last;
  for (const model of models) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const left = deadline - Date.now();
      if (left < 3000) break;
      // A hung call on the main model shouldn't eat the whole budget: give it 25s, then try the lighter one.
      last = await callOnce(model, body, Math.min(left, model === PRIMARY && models.length > 1 ? 25000 : left));
      if (last.ok) return last;
      // Quota errors (429) won't clear in seconds, and a timeout means the model is overloaded: move on.
      if (![500, 503].includes(last.status)) break;
      await new Promise(res => setTimeout(res, 2000 * (attempt + 1)));
    }
  }
  if (!last) last = { status: 504, msg: "out of time" };
  const code = last.status === 429 ? "rate_limited" : "server";
  throw Object.assign(new Error(`AI service error (${last.status}): ${last.msg}`), { code });
}
