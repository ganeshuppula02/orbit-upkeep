// Orbit Upkeep demo: page logic. Mia's answers come from /api/answer and /api/conflicts (Google Gemini on the server).
import { SOURCES, TESTS, TICKETS } from "./data/brand.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); Object.assign(e, props); e.append(...kids.filter((k) => k != null)); return e; };
const pill = (text, cls) => el("span", { className: "pill " + cls, textContent: text });
const DAY = 864e5;
const fmt = (offset) => new Date(Date.now() + offset * DAY).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const ago = (n) => (n === 0 ? "today" : n === 1 ? "yesterday" : n + " days ago");
const titleOf = (id) => (SOURCES.find((s) => s.id === id) || { title: id === "order_lookup" ? "Order lookup" : id }).title;

/* ---------- State (saved in this browser) ---------- */
const KEY = "orbit_upkeep_v1";
const fresh = () => ({ texts: {}, reviewed: {}, updated: {}, conflicts: null, decisions: [], tests: null, baseline: null, live: false, draft: null, replay: null, chat: [], inbox: [], audit: [], changes: 0 });
let S;
try { S = { ...fresh(), ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { S = fresh(); }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };
function audit(msg) { S.audit.unshift({ t: Date.now(), msg }); save(); drawAudit(); }

const textOf = (s) => S.texts[s.id] ?? s.text;
const updatedOf = (s) => (S.updated[s.id] !== undefined ? Math.round((S.updated[s.id] - Date.now()) / DAY) : s.updated);
const expired = (s) => s.reviewBy < 0 && !S.reviewed[s.id];
const approvedSources = (override) => SOURCES.filter((s) => !expired(s)).map((s) => ({ id: s.id, title: s.title, text: override && override.id === s.id ? override.text : textOf(s) }));
const decisionsPayload = () => S.decisions.map((d) => ({ topic: d.topic, winner: titleOf(d.winner), loser: titleOf(d.loser) }));
const openConflicts = () => (S.conflicts || []).filter((c) => !S.decisions.some((d) => d.topic === c.topic));

/* ---------- Server calls ---------- */
const ERRORS = { rate_limited: "The free AI quota is busy. Wait a minute and try again.", invalid_json: "Mia's reply wasn't valid JSON. Try again.", server: "The server had a problem. Try again in a moment." };
async function api(path, body) {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw { code: data.code || "server" };
  return data;
}
const errMsg = (e) => ERRORS[e && e.code] || ERRORS.server;
async function batch(items, override) {
  const out = await api("/api/answer", { mode: "batch", items, sources: approvedSources(override), decisions: decisionsPayload() });
  const byId = Object.fromEntries((out.items || []).map((x) => [x.id, x]));
  // If the model skipped one, ask again for just the missing ones.
  const missing = items.filter((x) => !byId[x.id]);
  if (missing.length && missing.length < items.length) {
    const again = await api("/api/answer", { mode: "batch", items: missing, sources: approvedSources(override), decisions: decisionsPayload() });
    (again.items || []).forEach((x) => (byId[x.id] = x));
  }
  return byId;
}
const STATUS = { answered: ["Answered", "p-green"], handoff: ["Handed off", "p-amber"], gap: ["Needs a fix", "p-red"] };
const statusPill = (st) => pill(...(STATUS[st] || ["?", "p-grey"]));
const srcLine = (item) => (item.sources && item.sources.length ? "Source: " + item.sources.map(titleOf).join(", ") : "No source used");

/* ---------- Tabs ---------- */
document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => {
  document.querySelectorAll("nav button").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
  document.querySelectorAll("main section").forEach((s) => (s.hidden = s.id !== "tab-" + b.dataset.tab));
  drawAll();
}));
function drawNav() {
  const done = { sources: S.conflicts && !openConflicts().length, tests: S.live, change: S.changes > 0, replay: !!S.replay };
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("done", !!done[b.dataset.tab]));
  $("livePill").textContent = S.live ? "Live" : "Not live"; $("livePill").className = "live " + (S.live ? "on" : "off");
}

/* ---------- 1. Sources ---------- */
function drawSources() {
  const rows = $("srcRows"); rows.replaceChildren();
  const inOpen = new Set(openConflicts().flatMap((c) => [c.a.source, c.b.source]));
  SOURCES.forEach((s) => {
    const up = updatedOf(s);
    const fresh = s.synced && up === 0 ? "Synced today" : "Updated " + ago(-up);
    const due = expired(s) ? "Review was due " + ago(-s.reviewBy) : "Review by " + fmt(s.reviewBy);
    let status;
    if (expired(s)) {
      const b = el("button", { className: "btn ghost small", textContent: "Mark reviewed" });
      b.onclick = () => { S.reviewed[s.id] = true; S.updated[s.id] = Date.now(); S.tests = null; audit(`${s.owner.split(" ·")[0]} marked “${s.title}” as reviewed. Mia can use it again.`); drawAll(); };
      status = el("div", {}, pill("Expired · not used", "p-red"), el("div", { style: "margin-top:6px" }, b));
    } else if (inOpen.has(s.id)) status = pill("Conflict", "p-amber");
    else status = pill("Live", "p-green");
    const details = el("details", {}, el("summary", { textContent: "Show text" }), el("div", { className: "src-text", textContent: textOf(s) }));
    rows.append(el("tr", {},
      el("td", {}, el("b", { textContent: s.title }), el("small", { textContent: s.kind }), details),
      el("td", { className: "hide-sm", textContent: s.owner }),
      el("td", {}, document.createTextNode(fresh), el("small", { textContent: due })),
      el("td", {}, status)));
  });
  rows.append(el("tr", {},
    el("td", {}, el("b", { textContent: "Order status lookup" }), el("small", { textContent: "Shopify Orders · read-only (simulated)" })),
    el("td", { className: "hide-sm", textContent: "Rahul · Operations" }),
    el("td", { textContent: "Live connection" }), el("td", {}, pill("Live", "p-green"))));
  drawConflicts();
}
function drawConflicts() {
  const box = $("conflicts"); box.replaceChildren();
  if (!S.conflicts) return;
  $("scanStatus").textContent = S.conflicts.length ? `${S.conflicts.length} conflict${S.conflicts.length > 1 ? "s" : ""} found. ${openConflicts().length ? openConflicts().length + " still block launch." : "All resolved — launch is unblocked."}` : "No conflicts found.";
  S.conflicts.forEach((c) => {
    const d = S.decisions.find((x) => x.topic === c.topic);
    const side = (x, other) => {
      const won = d && d.winner === x.source;
      const b = el("button", { className: "btn" + (won ? "" : " ghost"), textContent: won ? "✓ Source of truth" : "Use this one" });
      b.disabled = !!d;
      b.onclick = () => {
        S.decisions.push({ topic: c.topic, winner: x.source, loser: other.source }); S.tests = null;
        audit(`Conflict “${c.topic}”: chose “${titleOf(x.source)}” over “${titleOf(other.source)}”.`); drawAll();
      };
      return el("div", { className: "side" + (won ? " won" : "") }, el("span", { className: "src", textContent: titleOf(x.source) }), el("q", { textContent: x.quote }), b);
    };
    const card = el("div", { className: "conflict" },
      el("h3", { textContent: "Sources disagree: " + c.topic }),
      el("p", { textContent: "Customers asking about this could get either answer. Choose which source is current." }),
      el("div", { className: "sides" }, side(c.a, c.b), side(c.b, c.a)));
    if (d) card.append(el("div", { className: "resolved", textContent: `Resolved: Mia now follows “${titleOf(d.winner)}” on ${c.topic.toLowerCase()}. Tell ${SOURCES.find((s) => s.id === d.loser).owner.split(" ·")[0]} to fix “${titleOf(d.loser)}”.` }));
    box.append(card);
  });
}
$("scanBtn").onclick = async () => {
  $("scanBtn").disabled = true; $("scanStatus").className = "status"; $("scanStatus").textContent = "Reading every source and comparing them…";
  try {
    const all = SOURCES.map((s) => ({ id: s.id, title: s.title, text: textOf(s) }));
    const out = await api("/api/conflicts", { sources: all });
    S.conflicts = out.conflicts || [];
    S.decisions = S.decisions.filter((d) => S.conflicts.some((c) => c.topic === d.topic));
    audit(`Source check: ${S.conflicts.length} conflict(s) found${S.conflicts.length ? " (" + S.conflicts.map((c) => c.topic).join(", ") + ")" : ""}.`);
  } catch (e) { $("scanStatus").textContent = errMsg(e); $("scanStatus").className = "status err"; }
  $("scanBtn").disabled = false; drawAll();
};

/* ---------- 2. Test & launch ---------- */
function drawTests() {
  const gate = $("launchGate");
  const open = openConflicts().length;
  gate.hidden = false;
  if (!S.conflicts) gate.textContent = "Launch is blocked: check the sources for conflicts first (step 1).";
  else if (open) gate.textContent = `Launch is blocked: ${open} source conflict${open > 1 ? "s" : ""} still need${open > 1 ? "" : "s"} a decision (step 1). You can still run the tests to see the damage.`;
  else if (S.live) gate.textContent = "Mia is live. These approved answers are the baseline for policy changes (step 3).";
  else gate.hidden = true;
  $("approveBtn").disabled = !S.tests || !S.conflicts || open > 0;
  $("approveBtn").textContent = S.live ? "Approve these answers again" : "Approve answers & go live";
  const items = S.tests || (S.live && S.baseline);
  $("testCard").hidden = $("testStats").hidden = !items;
  if (!items) return;
  const list = TESTS.map((t) => [t, items[t.id]]).filter(([, x]) => x);
  const n = (st) => list.filter(([, x]) => x.status === st).length;
  $("testStats").replaceChildren(
    stat(n("answered"), "answered from a source"), stat(n("handoff"), "handed to a person on purpose"), stat(n("gap"), "need a fix (no source covers it)"),
    stat(list.length + " / " + TESTS.length, S.tests ? "questions in this run" : "approved answers"));
  const rows = $("testRows"); rows.replaceChildren();
  list.forEach(([t, x]) => rows.append(el("tr", {},
    el("td", { textContent: t.q }),
    el("td", {}, document.createTextNode(x.answer), el("small", { textContent: srcLine(x) + (x.status !== "answered" ? " · " + x.reason : "") })),
    el("td", {}, statusPill(x.status)))));
}
const stat = (big, label) => el("div", { className: "stat" }, el("b", { textContent: String(big) }), el("span", { textContent: label }));
$("testBtn").onclick = async () => {
  $("testBtn").disabled = true; $("testStatus").className = "status"; $("testStatus").textContent = `Asking Mia all ${TESTS.length} saved questions…`;
  try {
    S.tests = await batch(TESTS.map((t) => ({ id: t.id, q: t.q })));
    $("testStatus").textContent = "Done. Read the answers, then approve.";
    audit(`Ran ${TESTS.length} saved test questions.`);
  } catch (e) { $("testStatus").textContent = errMsg(e); $("testStatus").className = "status err"; }
  $("testBtn").disabled = false; drawAll();
};
$("approveBtn").onclick = () => {
  S.baseline = S.tests; S.tests = null; const first = !S.live; S.live = true;
  audit(first ? `Priya approved ${Object.keys(S.baseline).length} test answers. Mia is live.` : "Priya re-approved the test answers.");
  $("testStatus").textContent = first ? "Mia is live." : "Approved."; drawAll();
};

/* ---------- 3. Policy change ---------- */
SOURCES.forEach((s) => $("chSource").append(el("option", { value: s.id, textContent: s.title })));
$("chSource").onchange = () => { $("chText").value = textOf(SOURCES.find((s) => s.id === $("chSource").value)); };
$("chSource").onchange();
$("simBtn").onclick = () => {
  $("chSource").value = "returns_help";
  const t = textOf(SOURCES[0]);
  $("chText").value = /within 14 days/.test(t) ? t.replace("within 14 days", "within 10 days") : t;
  $("chStatus").textContent = /within 14 days/.test(t) ? "Draft edited: 14 → 10 days. Now re-test." : "The window is no longer 14 days; edit the text yourself.";
};
function drawChange() {
  $("changeGate").hidden = !!S.live; $("changeEditor").hidden = !S.live;
  const d = S.draft; $("chResult").hidden = !d || !S.live;
  if (!d || !S.live) return;
  const src = SOURCES.find((s) => s.id === d.source);
  const changed = TESTS.filter((t) => d.changed.includes(t.id));
  $("chStats").replaceChildren(
    stat(changed.length, `of ${TESTS.length} saved questions would now answer differently`),
    stat(TESTS.length - changed.length, "unaffected, still passing"),
    stat("Waiting", "needs approval from " + src.owner.split(" ·")[0]));
  const box = $("chDiffs"); box.replaceChildren();
  if (!changed.length) box.append(el("p", { className: "note", textContent: "No saved answer changes. The edit doesn't affect what customers are told." }));
  changed.forEach((t) => {
    const b = S.baseline[t.id], a = d.items[t.id];
    box.append(el("div", { className: "diff" }, el("div", { className: "q", textContent: "“" + t.q + "”" }),
      el("div", { className: "ba" },
        el("div", { className: "b" }, el("small", { textContent: "BEFORE · " + STATUS[b.status][0].toUpperCase() }), document.createTextNode(b.answer)),
        el("div", { className: "a" }, el("small", { textContent: "AFTER · " + STATUS[a.status][0].toUpperCase() }), document.createTextNode(a.answer)))));
  });
}
$("retestBtn").onclick = async () => {
  const id = $("chSource").value, text = $("chText").value.trim();
  const src = SOURCES.find((s) => s.id === id);
  if (text === textOf(src).trim()) { $("chStatus").textContent = "Nothing changed in the text yet."; return; }
  $("retestBtn").disabled = true; $("chStatus").className = "status"; $("chStatus").textContent = `Re-running ${TESTS.length} saved questions against the approved answers…`;
  try {
    // Editing an expired source counts as reviewing it, so the draft is tested with it included.
    const wasExpired = expired(src); if (wasExpired) S.reviewed[id] = true;
    const items = await batch(TESTS.map((t) => ({ id: t.id, q: t.q, prev: S.baseline[t.id] && S.baseline[t.id].answer })), { id, text });
    if (wasExpired) delete S.reviewed[id];
    const changed = TESTS.filter((t) => items[t.id] && S.baseline[t.id] && (items[t.id].answer.trim() !== S.baseline[t.id].answer.trim() || items[t.id].status !== S.baseline[t.id].status)).map((t) => t.id);
    S.draft = { source: id, text, items, changed };
    audit(`Policy change drafted in “${src.title}”: ${changed.length} of ${TESTS.length} saved answers would change. Waiting for ${src.owner.split(" ·")[0]}.`);
    $("chStatus").textContent = "";
  } catch (e) { $("chStatus").textContent = errMsg(e); $("chStatus").className = "status err"; }
  $("retestBtn").disabled = false; drawAll();
};
$("chApprove").onclick = () => {
  const d = S.draft, src = SOURCES.find((s) => s.id === d.source);
  S.texts[d.source] = d.text; S.updated[d.source] = Date.now(); S.reviewed[d.source] = true;
  for (const t of TESTS) if (d.items[t.id]) S.baseline[t.id] = d.items[t.id];
  S.draft = null; S.changes++; S.replay = null;
  audit(`${src.owner.split(" ·")[0]} approved the change to “${src.title}”. ${d.changed.length} answer(s) updated; Mia now uses the new policy.`);
  $("chStatus").textContent = "Approved. Mia is answering with the new policy."; drawAll();
};
$("chReject").onclick = () => {
  const src = SOURCES.find((s) => s.id === S.draft.source);
  audit(`Change to “${src.title}” rejected. Mia keeps the old policy.`);
  S.draft = null; $("chSource").onchange(); $("chStatus").textContent = "Rejected. Nothing changed for customers."; drawAll();
};

/* ---------- 4. Ticket replay ---------- */
let filterCat = null;
const CATS = [...new Set(TICKETS.map((t) => t.cat))];
function drawReplay() {
  $("replayOut").hidden = !S.replay;
  if (!S.replay) return;
  const res = TICKETS.map((t) => [t, S.replay[t.id]]).filter(([, x]) => x);
  const n = (st) => res.filter(([, x]) => x.status === st).length;
  const pct = (k) => Math.round((100 * k) / (res.length || 1));
  const vol = +$("volume").value || 0, cost = +$("cost").value || 0;
  const saved = Math.round((n("answered") / (res.length || 1)) * vol * cost);
  $("replayStats").replaceChildren(
    stat(pct(n("answered")) + "%", "resolved with the right source"), stat(pct(n("handoff")) + "%", "handed to a person on purpose"),
    stat(n("gap"), "answers flagged to fix before launch"), stat("₹" + saved.toLocaleString("en-IN"), "estimated saving a month (edit the inputs above)"));
  const bars = $("bars"); bars.replaceChildren();
  CATS.forEach((c) => {
    const r = res.filter(([t]) => t.cat === c), k = (st) => r.filter(([, x]) => x.status === st).length, w = (st) => (100 * k(st)) / (r.length || 1) + "%";
    const row = el("div", { className: "bar-row", title: "Show these tickets" }, el("span", { textContent: c }),
      el("div", { className: "bar" }, el("i", { className: "i-res", style: "width:" + w("answered") }), el("i", { className: "i-hand", style: "width:" + w("handoff") }), el("i", { className: "i-gap", style: "width:" + w("gap") })),
      el("span", { textContent: String(r.length) }));
    row.onclick = () => { filterCat = filterCat === c ? null : c; drawReplay(); };
    if (filterCat === c) row.style.fontWeight = "700";
    bars.append(row);
  });
  const fixes = $("fixes"); fixes.replaceChildren();
  const gaps = res.filter(([, x]) => x.status === "gap");
  SOURCES.filter(expired).forEach((s) => fixes.append(el("li", {}, el("b", { textContent: `“${s.title}” is expired, so Mia isn't using it.` }), document.createTextNode(` Ask ${s.owner.split(" ·")[0]} to review it (step 1): some flagged answers below may come from this.`))));
  if (!gaps.length && !fixes.children.length) fixes.append(el("li", { textContent: "Nothing flagged. Every ticket was answered or handed off on purpose." }));
  gaps.forEach(([t, x]) => fixes.append(el("li", {}, el("b", { textContent: x.reason }), document.createTextNode(" — “" + t.text + "”"))));
  $("ticketsTitle").textContent = filterCat ? filterCat + " tickets (click the topic again for all)" : "All tickets";
  const rows = $("ticketRows"); rows.replaceChildren();
  res.filter(([t]) => !filterCat || t.cat === filterCat).forEach(([t, x]) => rows.append(el("tr", {},
    el("td", {}, document.createTextNode(t.text), el("small", { textContent: t.cat })),
    el("td", {}, document.createTextNode(x.answer), el("small", { textContent: srcLine(x) + (x.status !== "answered" ? " · " + x.reason : "") })),
    el("td", {}, statusPill(x.status)))));
}
$("volume").oninput = $("cost").oninput = drawReplay;
$("replayBtn").onclick = async () => {
  $("replayBtn").disabled = true; $("replayStatus").className = "status";
  const out = {}; const size = 12;
  try {
    for (let i = 0; i < TICKETS.length; i += size) {
      $("replayStatus").textContent = `Replaying tickets ${i + 1}–${Math.min(i + size, TICKETS.length)} of ${TICKETS.length}…`;
      Object.assign(out, await batch(TICKETS.slice(i, i + size).map((t) => ({ id: t.id, q: t.text }))));
    }
    S.replay = out; filterCat = null;
    const k = Object.values(out);
    audit(`Ticket replay: ${k.filter((x) => x.status === "answered").length} resolved, ${k.filter((x) => x.status === "handoff").length} handed off, ${k.filter((x) => x.status === "gap").length} flagged, of ${TICKETS.length}.`);
    $("replayStatus").textContent = "";
  } catch (e) { $("replayStatus").textContent = errMsg(e); $("replayStatus").className = "status err"; }
  $("replayBtn").disabled = false; drawAll();
};

/* ---------- 5. Live chat & handoff ---------- */
const CHIPS = ["Where is my order TT10482?", "mera order TT10398 abhi tak nahi aaya", "How many days do I have to return?", "Can I exchange for a bigger size?", "Refund do abhi, teesri baar bol rahi hoon!", "The kurta arrived torn", "Is COD available on a Rs 4,000 order?"];
CHIPS.forEach((c) => { const b = el("button", { className: "chip", type: "button", textContent: c }); b.onclick = () => { $("chatIn").value = c; sendChat(); }; $("chatChips").append(b); });
function drawChat() {
  const gate = $("chatGate");
  gate.hidden = S.live; gate.textContent = "Mia isn't live yet. This is a preview using the current sources and decisions.";
  const box = $("msgs"); box.replaceChildren();
  if (!S.chat.length) box.append(el("div", { className: "msg mia", textContent: "Hi! I'm Mia, Tulsi & Thread's AI assistant. Ask me about orders, returns, shipping, payments or sizes." }));
  S.chat.forEach((m) => {
    const d = el("div", { className: "msg " + m.role, textContent: m.text });
    if (m.role === "mia" && m.status) d.append(el("span", { className: "meta", textContent: (m.status !== "answered" ? STATUS[m.status][0] + " · " : "") + m.src }));
    box.append(d);
  });
  box.scrollTop = box.scrollHeight;
  const inbox = $("inbox"); inbox.replaceChildren();
  S.inbox.forEach((h) => inbox.append(el("div", { className: "card handoff" },
    el("div", { className: "row" }, statusPill(h.status), pill("Mood: " + h.sentiment, h.sentiment === "angry" ? "p-red" : h.sentiment === "calm" ? "p-grey" : "p-blue"), el("span", { className: "note", textContent: new Date(h.t).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) })),
    el("dl", {},
      el("dt", { textContent: "Summary" }), el("dd", { textContent: h.summary }),
      el("dt", { textContent: "Customer said" }), el("dd", { textContent: "“" + h.message + "”" }),
      el("dt", { textContent: "Why handed off" }), el("dd", { textContent: h.reason }),
      el("dt", { textContent: "Sources checked" }), el("dd", { textContent: h.sources.length ? h.sources.map(titleOf).join(", ") : "None covered it" }),
      el("dt", { textContent: "Mia told them" }), el("dd", { textContent: h.answer })))));
}
async function sendChat() {
  const text = $("chatIn").value.trim(); if (!text) return;
  $("chatIn").value = ""; $("sendBtn").disabled = true;
  const history = S.chat.slice(-8).map((m) => ({ role: m.role, text: m.text }));
  S.chat.push({ role: "me", text }); drawChat();
  $("msgs").append(el("div", { className: "msg mia", textContent: "Mia is typing…" }));
  try {
    const x = await api("/api/answer", { mode: "chat", message: text, history, sources: approvedSources(), decisions: decisionsPayload() });
    S.chat.push({ role: "mia", text: x.answer, status: x.status, src: srcLine(x) });
    if (x.status !== "answered") {
      S.inbox.unshift({ t: Date.now(), message: text, answer: x.answer, status: x.status, reason: x.reason, sentiment: x.sentiment, summary: x.summary, sources: x.sources || [] });
      audit(`Handoff to an agent: ${x.summary} (${x.reason}).`);
    }
  } catch (e) { S.chat.push({ role: "mia", text: "⚠ " + errMsg(e) }); }
  S.chat = S.chat.slice(-30); save(); $("sendBtn").disabled = false; drawChat(); $("chatIn").focus();
}
$("composer").onsubmit = (e) => { e.preventDefault(); sendChat(); };

/* ---------- Audit ---------- */
function drawAudit() {
  const l = $("auditList"); l.replaceChildren();
  if (!S.audit.length) l.append(el("li", { className: "note", textContent: "Nothing yet. Start with step 1." }));
  S.audit.forEach((a) => l.append(el("li", {}, el("time", { textContent: new Date(a.t).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) }), document.createTextNode(a.msg))));
}
$("resetBtn").onclick = () => { if (confirm("Reset the whole demo?")) { S = fresh(); save(); $("chSource").onchange(); drawAll(); } };

function drawAll() { save(); drawNav(); drawSources(); drawTests(); drawChange(); drawReplay(); drawChat(); drawAudit(); }
drawAll();
