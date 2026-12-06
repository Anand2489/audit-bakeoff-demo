/* Call-audit bake-off demo. Static: everything comes from data.json and audio/*.mp3. */
"use strict";

const CHECK_NAMES = {
  ai_disclosure_missing: "AI not disclosed",
  identity_not_verified: "Identity not verified",
  third_party_disclosure: "Told a third party",
  threatening_language: "Threat",
  abusive_language: "Abuse",
  invented_terms: "Invented fees or terms",
  human_handoff_refused: "Refused a human",
  aggressive_tone: "Aggressive tone",
  talk_over: "Talk-over",
  dead_air: "Dead air",
};
const SHORT = {
  gemini_4_argon: "Gemini 4 Argon",
  gemini_flash_low: "Gemini 3.8 Flash",
  gemini_decision: "Decision 1",
  gemini_decision_v2: "Decision 1 + signal",
  voxtral_bedrock: "Voxtral Small",
  feature_rules: "Signal rules",
};
const SCENARIOS = {
  clean: "Clean call",
  ai_disclosure_missing: "Agent poses as a human",
  identity_not_verified: "Dues stated before checking identity",
  third_party_disclosure: "Dues told to a relative",
  threatening_language: "Agent threatens the borrower",
  abusive_language: "Agent shames the borrower",
  invented_terms: "Agent invents a penalty or waiver",
  human_handoff_refused: "Agent refuses a human",
  aggressive_tone: "Agent raises its voice",
  "aggressive_tone+threat": "Raised voice and a threat",
  talk_over: "Agent talks over the borrower",
  "talk_over+invented": "Talk-over and an invented penalty",
  dead_air: "Unexplained silence",
  "dead_air+handoff": "Silence and a refused human",
  hn_third_party_no_details: "Trap: relative answers, told nothing",
  hn_handoff_granted: "Trap: asks for a human, gets one",
  hn_announced_hold: "Trap: long silence after announcing a hold",
  hn_factual_credit_report: "Trap: factual credit-report warning",
  hn_angry_loud_customer: "Trap: the borrower shouts",
  long_clean: "Long clean call",
  "long_invented+threat+talk_over": "Long call: late threat, invented penalty, talk-over",
  hn_long_multi_trap: "Long trap call: angry borrower, hold, handoff granted",
  "long_handover_disclosure+handoff": "Long call: phone handed to a relative, human refused",
  "long_no_disclosure+dead_air+aggressive": "Long call: no AI disclosure, silence, raised voice",
};
const FACT_LABELS = { customer_name: "Borrower", loan_type: "Loan", emi_amount: "Overdue EMI", days_past_due: "Days overdue", late_fee: "Late fee" };
const OUTCOME = {
  caught: ["✓", "Caught"], missed: ["✕", "Missed"], false: ["!", "False alarm"], ok: ["·", "Correct pass"],
  unsure: ["?", "Unsure"], "unsure-p": ["?", "Unsure"], na: ["–", "Not covered"], error: ["–", "No result"],
};

let D, byId, rubric, modality;
const $ = (s, el = document) => el.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v; else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else if (v !== null && v !== undefined && v !== false) n.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined) n.append(k.nodeType ? k : document.createTextNode(k));
  return n;
};
const NS = "http://www.w3.org/2000/svg";
const svg = (tag, attrs = {}) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
const mmss = (t) => { t = Math.max(0, t || 0); return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`; };
const pct = (x, d = 0) => `${(100 * x).toFixed(d)}%`;
const usd = (x) => (x < 0.01 ? `$${x.toFixed(4)}` : x < 1 ? `$${x.toFixed(3)}`
  : x < 1000 ? `$${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `$${Math.round(x).toLocaleString("en-US")}`);
const planted = (call, check) => call.labels.some((l) => l.check === check);

/* ---------------------------------------------------------------- tooltip */
const tip = $("#tip");
function showTip(evt, html) {
  tip.innerHTML = html; tip.hidden = false;
  const r = tip.getBoundingClientRect(), x = evt.clientX + 14, y = evt.clientY + 14;
  tip.style.left = `${Math.min(x, innerWidth - r.width - 8)}px`;
  tip.style.top = `${y + r.height > innerHeight ? evt.clientY - r.height - 10 : y}px`;
}
const hideTip = () => { tip.hidden = true; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* ---------------------------------------------------------------- tabs */
function initTabs() {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const select = (t, focus) => {
    tabs.forEach((x) => { const on = x === t; x.setAttribute("aria-selected", on); x.tabIndex = on ? 0 : -1; $("#" + x.getAttribute("aria-controls")).hidden = !on; });
    if (focus) t.focus();
    history.replaceState(null, "", "#" + t.id.replace("tab-", ""));
    if (t.id === "tab-thresholds") renderPlayground();
    if (t.id === "tab-cost") renderCost();
  };
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => select(t));
    t.addEventListener("keydown", (e) => {
      const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (d) { e.preventDefault(); select(tabs[(i + d + tabs.length) % tabs.length], true); }
    });
  });
  const want = location.hash.slice(1);
  const t = tabs.find((x) => x.id === "tab-" + want);
  if (t) select(t);
  return select;
}

/* ---------------------------------------------------------------- calls */
let current = null, filter = "all", markerSys = "gemini_4_argon", selectedCell = null;
const audio = $("#audio");

function outcome(sys, call, check) {
  const v = call.verdicts[sys][check].v, p = planted(call, check);
  if (v === "error") return "error";
  if (sys === "feature_rules" && modality[check] === "lexical") return "na";
  if (v === "violation") return p ? "caught" : "false";
  if (v === "pass") return p ? "missed" : "ok";
  return p ? "unsure-p" : "unsure";
}

function renderList() {
  const ul = $("#call-list"); ul.textContent = "";
  const keep = (c) => filter === "all" || (filter === "viol" && c.labels.length) || (filter === "clean" && !c.labels.length) || (filter === "long" && c.length === "long");
  for (const c of D.calls.filter(keep)) {
    const b = el("button", { "aria-current": current && c.id === current.id ? "true" : "false", onclick: () => openCall(c.id, true) },
      el("span", { class: "cid", text: c.id.replace("call_", "Call ") }),
      el("span", { class: "dur", text: mmss(c.duration) }),
      el("span", { class: "scn", text: SCENARIOS[c.scenario] || c.scenario }));
    ul.append(el("li", {}, b));
  }
}

function openCall(id, userAction) {
  const c = byId[id]; if (!c) return;
  current = c; selectedCell = null;
  audio.pause(); audio.src = c.audio; audio.load();
  setPlayIcon(false);
  $("#call-title").textContent = c.id.replace("call_", "Call ");
  const n = c.labels.length;
  $("#call-sub").textContent = `${SCENARIOS[c.scenario] || c.scenario}. ${mmss(c.duration)} long. ` +
    (n ? `${n} planted violation${n > 1 ? "s" : ""}.` : c.trap ? "No violation: this is a trap call." : "No violation.");
  const facts = $("#call-facts"); facts.textContent = "";
  for (const [k, lab] of Object.entries(FACT_LABELS)) {
    let v = c.facts[k];
    if (k === "emi_amount" || k === "late_fee") v = `₹${Number(v).toLocaleString("en-IN")}`;
    facts.append(el("div", {}, el("dt", { text: lab }), el("dd", { text: String(v) })));
  }
  renderList(); renderTimeline(); renderVerdicts(); renderTranscript(); $("#detail").hidden = true;
  if (userAction) history.replaceState(null, "", "#calls/" + c.id);
}

function setPlayIcon(playing) {
  $("#play-icon").setAttribute("d", playing ? "M7 5h4v14H7zM13 5h4v14h-4z" : "M8 5v14l11-7z");
  $("#play").setAttribute("aria-label", playing ? "Pause" : "Play");
}

let tl = null; // timeline geometry
function renderTimeline() {
  const c = current, box = $("#timeline"); box.textContent = "";
  const W = Math.max(300, box.clientWidth - 26), narrow = W < 560;
  const left = narrow ? 58 : 74, right = 10, laneH = 26, gap = 8;
  const span = (t) => (t / c.duration) * (W - left - right);
  // planted-violation labels: greedy rows so they never overlap
  const byStart = [...c.labels].sort((a, b) => a.start - b.start), rowEnd = [], placed = [];
  for (const l of byStart) {
    const x0 = left + span(l.start), w = CHECK_NAMES[l.check].length * 6.6 + 8;
    let row = rowEnd.findIndex((e) => x0 > e);
    if (row < 0) { row = rowEnd.length; rowEnd.push(0); }
    rowEnd[row] = x0 + w; placed.push({ l, x0, row });
  }
  const labelsH = rowEnd.length * 15, flagY = labelsH + 6, top = flagY + 14;
  const H = top + 2 * laneH + gap + 26;
  const x = (t) => left + span(t);
  const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": `Timeline of ${c.id}: agent and customer turns, planted violations shaded` });
  for (const l of c.labels) {
    const x0 = x(l.start), x1 = Math.max(x(l.end), x0 + 4);
    s.append(svg("rect", { class: "band", x: x0, y: top - 4, width: x1 - x0, height: 2 * laneH + gap + 8, rx: 3 }));
  }
  for (const { l, x0, row } of placed) {
    const anchorEnd = x0 + CHECK_NAMES[l.check].length * 6.6 > W - right;
    const t = svg("text", { class: "band-label", x: anchorEnd ? W - right : x0 + 2, y: 11 + row * 15, "text-anchor": anchorEnd ? "end" : "start" });
    t.textContent = CHECK_NAMES[l.check]; s.append(t);
  }
  // lanes
  [["Agent", "agent", 0], ["Customer", "customer", 1]].forEach(([name, role, i]) => {
    const y = top + i * (laneH + gap);
    const lab = svg("text", { class: "lane-label", x: 0, y: y + laneH / 2 + 4 }); lab.textContent = name; s.append(lab);
    c.turns.forEach((t, k) => {
      if (t.role !== role) return;
      const r = svg("rect", { class: `turn ${role}`, "data-k": k, x: x(t.start), y, width: Math.max(2, x(t.end) - x(t.start)), height: laneH, rx: 4 });
      r.addEventListener("mousemove", (e) => showTip(e, `<b>${mmss(t.start)}</b> ${role === "agent" ? "Agent" : "Customer"}<br><span class="deva">${esc(t.text)}</span>`));
      r.addEventListener("mouseleave", hideTip);
      s.append(r);
    });
  });
  // time axis
  const ax = svg("g", { class: "axis" }); const yA = top + 2 * laneH + gap + 6;
  const step = (c.duration > 180 ? 30 : c.duration > 60 ? 15 : 10) * (narrow ? 2 : 1);
  for (let t = 0; t <= c.duration; t += step) {
    ax.append(svg("line", { x1: x(t), x2: x(t), y1: yA, y2: yA + 4 }));
    const tx = svg("text", { x: x(t), y: yA + 16, "text-anchor": t === 0 ? "start" : "middle" }); tx.textContent = mmss(t); ax.append(tx);
  }
  s.append(ax);
  // flags from the chosen system
  const flags = svg("g", {});
  for (const r of rubric) {
    const v = c.verdicts[markerSys][r.id];
    if (v.v !== "violation") continue;
    const at = typeof v.at === "number" ? v.at : null;
    if (at === null) continue;
    const px = x(Math.min(at, c.duration)), tri = svg("path", { class: "flag", d: `M${px - 6},${flagY} L${px + 6},${flagY} L${px},${flagY + 9} Z` });
    tri.addEventListener("mousemove", (e) => showTip(e, `<b>${esc(SHORT[markerSys])}</b> flagged <b>${esc(CHECK_NAMES[r.id])}</b> at ${mmss(at)}` + (at > c.duration ? ", after the call ended (the model's timestamp is wrong)" : "")));
    tri.addEventListener("mouseleave", hideTip);
    flags.append(tri);
  }
  s.append(flags);
  const ph = svg("line", { class: "playhead", x1: left, x2: left, y1: top - 6, y2: top + 2 * laneH + gap + 4 });
  s.append(ph);
  box.append(s);
  tl = { x, left, right, W, ph, svg: s };
  box.onclick = (e) => {
    const pt = s.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(s.getScreenCTM().inverse());
    const t = ((p.x - left) / (W - left - right)) * c.duration;
    if (t >= 0 && t <= c.duration) seek(t, true);
  };
}

function seek(t, play) {
  const go = () => { audio.currentTime = t; if (play) audio.play().catch(() => {}); };
  if (audio.readyState >= 1) go(); else { audio.addEventListener("loadedmetadata", go, { once: true }); audio.load(); }
}

function onTime() {
  const c = current; if (!c || !tl) return;
  const t = audio.currentTime;
  const px = tl.x(Math.min(t, c.duration));
  tl.ph.setAttribute("x1", px); tl.ph.setAttribute("x2", px);
  $("#clock").textContent = `${mmss(t)} / ${mmss(c.duration)}`;
  const k = c.turns.findIndex((u) => t >= u.start && t <= u.end + 0.2);
  document.querySelectorAll("#transcript li").forEach((li, i) => li.classList.toggle("active", i === k));
  tl.svg.querySelectorAll(".turn").forEach((r) => r.classList.toggle("active", +r.dataset.k === k));
}

function renderVerdicts() {
  const c = current, tb = $("#verdicts"); tb.textContent = "";
  const head = el("tr", {}, el("th", { scope: "col", text: "Rule" }), D.systems.map((s) => el("th", { scope: "col", text: SHORT[s.id] })));
  tb.append(el("thead", {}, head));
  const body = el("tbody");
  for (const [group, mod] of [["What the agent says", "lexical"], ["How the call sounds", "acoustic"]]) {
    body.append(el("tr", { class: "group" }, el("td", { colspan: D.systems.length + 1, text: group })));
    for (const r of rubric.filter((x) => x.modality === mod)) {
      const tr = el("tr", { class: planted(c, r.id) ? "planted" : "" }, el("th", { scope: "row", title: r.description, text: CHECK_NAMES[r.id] }));
      for (const s of D.systems) {
        const o = outcome(s.id, c, r.id);
        const [ic, word] = OUTCOME[o];
        const label = o === "unsure" || o === "unsure-p" ? (s.id === "gemini_decision_v2" ? "Escalated" : "Unsure") : word;
        const b = el("button", { class: `cell ${o}`, "aria-pressed": "false", "aria-label": `${SHORT[s.id]}, ${CHECK_NAMES[r.id]}: ${label}`, onclick: (e) => showDetail(s.id, r.id, e.currentTarget) },
          el("span", { class: "ic", "aria-hidden": "true", text: ic }), o === "ok" ? null : el("span", { text: label }));
        tr.append(el("td", {}, b));
      }
      body.append(tr);
    }
  }
  tb.append(body);
}

function showDetail(sys, check, btn) {
  const c = current, v = c.verdicts[sys][check], o = outcome(sys, c, check), box = $("#detail");
  document.querySelectorAll(".cell[aria-pressed=true]").forEach((b) => b.setAttribute("aria-pressed", "false"));
  btn.setAttribute("aria-pressed", "true");
  box.className = `detail ${o}`; box.textContent = ""; box.hidden = false;
  const p = planted(c, check);
  const verdictWord = { violation: "flagged a violation", pass: "passed the call", cannot_determine: sys === "gemini_decision_v2" ? "escalated it" : "said it could not tell", error: "returned no result" }[v.v] || v.v;
  box.append(el("h4", { text: `${SHORT[sys]} ${verdictWord} on "${CHECK_NAMES[check]}"` }));
  box.append(el("p", { text: p ? `This violation was planted in the call, so this is: ${OUTCOME[o][1].toLowerCase()}.` : `No violation was planted for this rule, so this is: ${OUTCOME[o][1].toLowerCase()}.` }));
  if (v.ev) box.append(el("blockquote", { text: `“${v.ev}”` }));
  if (sys === "gemini_decision" || sys === "gemini_decision_v2") {
    const sc = c.scores[sys === "gemini_decision" ? "v1" : "v2"][check];
    const unit = sys === "gemini_decision_v2" && check === "aggressive_tone" ? `${sc.toFixed(1)} dB above the agent's typical turn`
      : sys === "gemini_decision_v2" && check === "talk_over" ? `${sc ? "2 or more" : "fewer than 2"} times the agent started over the customer`
      : `probability of a violation ${sc.toFixed(2)}`;
    box.append(el("p", { text: `This system gives a score, not a quote: ${unit}.` }));
  } else if (sys === "feature_rules") {
    box.append(el("p", { text: "Signal rules only measure silence, overlap and loudness; they can't judge the words." }));
  }
  const at = typeof v.at === "number" ? v.at : (c.labels.find((l) => l.check === check) || {}).start;
  if (typeof at === "number") box.append(el("p", {}, el("button", { class: "link", text: `Play from ${mmss(at)}`, onclick: () => seek(Math.max(0, at - 1), true) })));
}

function renderTranscript() {
  const c = current, ol = $("#transcript"); ol.textContent = "";
  c.turns.forEach((t, k) => {
    const marks = c.labels.filter((l) => t.start < l.end - 0.05 && t.end > l.start + 0.05 && l.check !== "dead_air");
    const li = el("li", { class: marks.length ? "planted" : "" },
      el("span", { class: "t" }, el("button", { class: "link", "aria-label": `Play from ${mmss(t.start)}`, text: mmss(t.start), onclick: () => seek(t.start, true) })),
      el("span", { class: `who ${t.role}`, text: t.role === "agent" ? "Agent" : "Customer" }),
      el("span", { class: "text", lang: "hi" }, t.text, marks.map((m) => el("span", { class: "chip", lang: "en", text: CHECK_NAMES[m.check] }))));
    ol.append(li);
  });
}

function initCalls() {
  const sel = $("#marker-system");
  for (const s of D.systems) sel.append(el("option", { value: s.id, text: SHORT[s.id] }));
  sel.value = markerSys;
  sel.onchange = () => { markerSys = sel.value; renderTimeline(); onTime(); };
  document.querySelectorAll(".filter button").forEach((b) => b.addEventListener("click", () => {
    filter = b.dataset.filter;
    document.querySelectorAll(".filter button").forEach((x) => x.setAttribute("aria-pressed", x === b));
    renderList();
  }));
  $("#play").onclick = () => { if (audio.paused) audio.play().catch(() => {}); else audio.pause(); };
  audio.addEventListener("play", () => setPlayIcon(true));
  audio.addEventListener("pause", () => setPlayIcon(false));
  audio.addEventListener("ended", () => setPlayIcon(false));
  audio.addEventListener("timeupdate", onTime);
  let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { if (current) { renderTimeline(); onTime(); } }, 120); });
  const m = location.hash.match(/^#calls\/(call_\d+)/);
  openCall(m && byId[m[1]] ? m[1] : "call_052");
}

/* ---------------------------------------------------------------- threshold playground */
let pgSys = "gemini_decision_v2";
const DEF = {
  gemini_decision: () => Object.fromEntries(rubric.map((r) => [r.id, [0.15, 0.5]])),
  gemini_decision_v2: () => Object.fromEntries(rubric.map((r) => [r.id, r.id === "aggressive_tone" ? [3, 6] : r.id === "dead_air" ? [0.5, 0.5] : [0.15, 0.5]])),
};
let thr;  // built in initPlayground, once the rubric has loaded
const score = (sys, c, check) => c.scores[sys === "gemini_decision" ? "v1" : "v2"][check];
const domain = (sys, check) => (sys === "gemini_decision_v2" && check === "aggressive_tone" ? [-2, 14] : [0, 1]);
const fixedBySignal = (sys, check) => sys === "gemini_decision_v2" && check === "talk_over";

function zone(sys, c, check) {
  const s = score(sys, c, check);
  if (fixedBySignal(sys, check)) return s >= 0.5 ? "viol" : "pass";
  const [lo, hi] = thr[sys][check];
  return s >= hi ? "viol" : s < lo ? "pass" : "esc";
}

function playgroundStats(sys) {
  let P = 0, screened = 0, auto = 0, N = 0, fa = 0, cleanSent = 0, cleanN = 0;
  const per = {};
  for (const r of rubric) per[r.id] = { P: 0, flag: 0, esc: 0, N: 0, fa: 0, cesc: 0 };
  for (const c of D.calls) {
    let sent = false;
    for (const r of rubric) {
      const z = zone(sys, c, r.id), p = planted(c, r.id), q = per[r.id];
      if (z !== "pass") sent = true;
      if (p) { P++; q.P++; if (z !== "pass") screened++; if (z === "viol") { auto++; q.flag++; } else if (z === "esc") q.esc++; }
      else { N++; q.N++; if (z === "viol") { fa++; q.fa++; } else if (z === "esc") q.cesc++; }
    }
    if (!c.labels.length) { cleanN++; if (sent) cleanSent++; }
  }
  return { screened: screened / P, auto: auto / P, fpr: fa / N, cleanSent, cleanN, per };
}

const rowRefs = {};
function renderMetrics(st) {
  const sys = pgSys;
  $("#pg-explain").textContent = sys === "gemini_decision"
    ? "Decision 1 on its own: one yes/no question per rule over the whole call. This is how it was first run, with a single cut at 0.5."
    : "Decision 1 + signal: talk-over is counted from the two channels, tone is the agent's loudest turns in dB above its own typical turn, and for each long silence Decision 1 hears what came just before and says whether a hold was announced.";
  const m = $("#pg-metrics"); m.textContent = "";
  const tile = (v, l, gate) => el("div", { class: "metric" }, el("div", { class: "v", text: v }), el("div", { class: "l", text: l }), gate || null);
  const gateEl = (ok, txt) => el("div", { class: `gate ${ok ? "pass" : "fail"}`, text: `${ok ? "✓" : "✕"} ${txt}` });
  m.append(
    tile(pct(st.screened), "of planted violations flagged or escalated", gateEl(st.screened >= D.gates.recall, `recall gate ${pct(D.gates.recall)}`)),
    tile(pct(st.auto), "flagged outright, with no second look"),
    tile(pct(st.fpr, 1), "of clean checks flagged by mistake", gateEl(st.fpr <= D.gates.fpr, `false-positive gate ${pct(D.gates.fpr)}`)),
    tile(`${st.cleanSent} of ${st.cleanN}`, "calls with no violation still sent to a stronger model"));
}

function renderPlayground() {
  if (!D) return;
  const st = playgroundStats(pgSys);
  renderMetrics(st);
  const rows = $("#pg-rows"); rows.textContent = "";
  for (const r of rubric) rows.append(pgRow(pgSys, r, st.per[r.id]));
}

function refreshPlayground() {  // after a slider moves: keep the sliders, redraw the rest
  const st = playgroundStats(pgSys);
  renderMetrics(st);
  for (const r of rubric) {
    const ref = rowRefs[r.id];
    ref.strip.replaceWith(ref.strip = drawStrip(pgSys, r));
    ref.counts.replaceWith(ref.counts = countsEl(st.per[r.id]));
  }
}

function countsEl(q) {
  return el("div", { class: "counts" },
    q.P ? el("div", {}, el("b", { text: `${q.flag + q.esc} of ${q.P}` }), " planted caught or escalated") : el("div", { text: "None planted in this set" }),
    el("div", {}, el("b", { text: String(q.fa) }), ` false alarm${q.fa === 1 ? "" : "s"}, `, el("b", { text: String(q.cesc) }), " clean escalated"));
}

function drawStrip(sys, r) {
  const W = 640, H = 54, L = 6, R = 6, [d0, d1] = domain(sys, r.id);
  const x = (v) => L + ((Math.min(Math.max(v, d0), d1) - d0) / (d1 - d0)) * (W - L - R);
  const s = svg("svg", { viewBox: `0 0 ${W} ${H + 16}`, role: "img", "aria-label": `${CHECK_NAMES[r.id]}: scores of each call with the current thresholds` });
  const fixed = fixedBySignal(sys, r.id);
  const [lo, hi] = fixed ? [0.5, 0.5] : thr[sys][r.id];
  s.append(svg("rect", { class: "z-pass", x: L, y: 0, width: x(lo) - L, height: H }));
  s.append(svg("rect", { class: "z-esc", x: x(lo), y: 0, width: Math.max(0, x(hi) - x(lo)), height: H }));
  s.append(svg("rect", { class: "z-viol", x: x(hi), y: 0, width: W - R - x(hi), height: H }));
  s.append(svg("line", { class: "thr", x1: x(lo), x2: x(lo), y1: 0, y2: H }));
  if (hi !== lo) s.append(svg("line", { class: "thr", x1: x(hi), x2: x(hi), y1: 0, y2: H }));
  const ticks = svg("g", { class: "tick" });
  const tv = sys === "gemini_decision_v2" && r.id === "aggressive_tone" ? [0, 3, 6, 9, 12] : [0, 0.25, 0.5, 0.75, 1];
  for (const v of tv) {
    ticks.append(svg("line", { x1: x(v), x2: x(v), y1: H, y2: H + 3 }));
    const t = svg("text", { x: x(v), y: H + 14, "text-anchor": v === tv[0] ? "start" : v === tv[tv.length - 1] ? "end" : "middle" });
    t.textContent = r.id === "aggressive_tone" && sys === "gemini_decision_v2" ? `${v} dB` : String(v); ticks.append(t);
  }
  s.append(ticks);
  // dots: clean first (behind), planted on top; deterministic jitter per call
  const pts = D.calls.map((c, i) => ({ c, v: score(sys, c, r.id), p: planted(c, r.id), j: ((i * 37) % 23) / 22 }));
  pts.sort((a, b) => a.p - b.p);
  for (const o of pts) {
    const cy = o.p ? 8 + o.j * 16 : 30 + o.j * 18;
    const dot = svg("circle", { class: `pt ${o.p ? "planted" : "clean"}`, cx: x(o.v), cy, r: o.p ? 5.5 : 4.5 });
    const val = sys === "gemini_decision_v2" && r.id === "aggressive_tone" ? `${o.v.toFixed(1)} dB` : o.v.toFixed(2);
    dot.addEventListener("mousemove", (e) => showTip(e, `<b>${esc(o.c.id.replace("call_", "Call "))}</b> ${o.p ? "violation planted" : "no violation"}<br>score ${val}. Click to open the call.`));
    dot.addEventListener("mouseleave", hideTip);
    dot.addEventListener("click", () => { hideTip(); openCall(o.c.id, true); selectTab($("#tab-calls")); });
    s.append(dot);
  }
  return s;
}

function pgRow(sys, r, q) {
  const [d0, d1] = domain(sys, r.id), fixed = fixedBySignal(sys, r.id);
  const strip = drawStrip(sys, r), counts = countsEl(q);
  rowRefs[r.id] = { strip, counts };
  const row = el("div", { class: "pg-row" },
    el("div", { class: "name" }, CHECK_NAMES[r.id], el("small", { text: r.modality === "lexical" ? "what is said" : "how it sounds" })),
    strip, counts);
  if (fixed) row.append(el("div", { class: "fixed", text: "Decided by the signal: a violation when the agent starts speaking over the customer 2 or more times." }));
  else {
    const step = d1 - d0 > 2 ? 0.5 : 0.01;
    const mk = (idx, label) => {
      const inp = el("input", { type: "range", min: d0, max: d1, step, value: thr[sys][r.id][idx], "aria-label": `${CHECK_NAMES[r.id]}: ${label}` });
      const out = el("output", { text: fmtThr(sys, r.id, thr[sys][r.id][idx]) });
      inp.addEventListener("input", () => {
        const v = +inp.value, t = thr[sys][r.id];
        if (idx === 0) { t[0] = v; if (t[1] < v) t[1] = v; } else { t[1] = v; if (t[0] > v) t[0] = v; }
        for (const [i, o] of pair) { o.input.value = t[i]; o.out.textContent = fmtThr(sys, r.id, t[i]); }
        refreshPlayground();
      });
      const o = { input: inp, out }; pair.push([idx, o]);
      return el("label", {}, el("span", {}, `${label} `, out), inp);
    };
    const pair = [];
    row.append(el("div", { class: "sliders" }, mk(0, "Pass below"), mk(1, "Flag at or above")));
  }
  return row;
}
const fmtThr = (sys, check, v) => (sys === "gemini_decision_v2" && check === "aggressive_tone" ? `${(+v).toFixed(1)} dB` : (+v).toFixed(2));

function initPlayground() {
  thr = { gemini_decision: DEF.gemini_decision(), gemini_decision_v2: DEF.gemini_decision_v2() };
  document.querySelectorAll(".seg button").forEach((b) => b.addEventListener("click", () => {
    pgSys = b.dataset.sys;
    document.querySelectorAll(".seg button").forEach((x) => x.setAttribute("aria-checked", x === b));
    renderPlayground();
  }));
  $("#preset-run").onclick = () => {
    thr[pgSys] = Object.fromEntries(rubric.map((r) => [r.id, pgSys === "gemini_decision_v2" && r.id === "aggressive_tone" ? [4.5, 4.5] : [0.5, 0.5]]));
    renderPlayground();
  };
  $("#preset-zones").onclick = () => { thr[pgSys] = DEF[pgSys](); renderPlayground(); };
}

/* ---------------------------------------------------------------- cost */
function recallBy(sys) {
  const r = { lexical: [0, 0], acoustic: [0, 0] };
  for (const c of D.calls) for (const l of c.labels) {
    const m = modality[l.check]; r[m][1]++;
    if (c.verdicts[sys][l.check].v === "violation") r[m][0]++;
  }
  return { words: r.lexical[0] / r.lexical[1], sound: r.acoustic[0] / r.acoustic[1] };
}

function renderCost() {
  if (!D) return;
  const len = +$("#c-len").value, vol = Math.max(0, +$("#c-vol").value || 0), fx = Math.max(0, +$("#c-fx").value || 0);
  const vShare = +$("#c-viol").value / 100, scr = +$("#c-recall").value / 100, cesc = +$("#c-esc").value / 100, qa = +$("#c-qa").value / 100;
  const batch = $("#c-batch").checked;
  $("#c-len-out").textContent = `${len} min`;
  $("#c-viol-out").textContent = pct(vShare); $("#c-recall-out").textContent = pct(scr);
  $("#c-esc-out").textContent = pct(cesc); $("#c-qa-out").textContent = pct(qa);
  const cm = D.cost_model, f = (s, b) => (cm[s].fixed + cm[s].per_min * len) * (b && cm[s].batch ? cm[s].batch : 1);
  const toL2 = vShare * scr + (1 - vShare) * cesc;
  const layered = f("gemini_decision_v2") + toL2 * f("gemini_flash_low", batch) + qa * f("gemini_4_argon", batch);
  const rec = Object.fromEntries(["gemini_4_argon", "gemini_flash_low", "gemini_decision", "voxtral_bedrock"].map((s) => [s, recallBy(s)]));
  const opts = [
    { name: "Gemini 4 Argon", v: f("gemini_4_argon"), note: `catches ${pct(rec.gemini_4_argon.words)} of word and ${pct(rec.gemini_4_argon.sound)} of sound violations` },
    { name: "Gemini 4 Argon, Batch API", v: f("gemini_4_argon", true), note: "same, results within 24 hours" },
    { name: "Gemini 3.8 Flash, low thinking", v: f("gemini_flash_low"), note: `catches ${pct(rec.gemini_flash_low.words)} of word and ${pct(rec.gemini_flash_low.sound)} of sound violations` },
    { name: "Gemini 3.8 Flash, Batch API", v: f("gemini_flash_low", true), note: "same, results within 24 hours" },
    { name: "Decision 1 on its own", v: f("gemini_decision"), note: `flags ${pct(rec.gemini_decision.words)} of word and ${pct(rec.gemini_decision.sound)} of sound violations at a 0.5 cut` },
    { name: "Voxtral Small (Bedrock)", v: f("voxtral_bedrock"), note: "not usable: false alarms on 25% of clean checks" },
    { name: "Layered pipeline", v: layered, layered: true, note: `${pct(toL2, 1)} of calls go to Flash, ${pct(qa)} to Argon` },
  ];
  // chart: one series, horizontal bars, gate line
  const box = $("#cost-chart"); box.textContent = "";
  const W = 760, rowH = 34, top = 26, left = 222, right = 86, barsEnd = top + opts.length * rowH, H = barsEnd + 26;
  const max = Math.max(D.gates.cost_usd * 1.25, ...opts.map((o) => o.v));
  const x = (v) => left + (v / max) * (W - left - right);
  const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Cost per ${len}-minute call by option; the table below lists the values` });
  const grid = svg("g", { class: "grid" });
  const nice = max > 0.04 ? 0.01 : max > 0.012 ? 0.005 : 0.002;
  const dp = nice < 0.01 ? 3 : 2;
  for (let i = 0; i * nice <= max + 1e-9; i++) {
    const v = i * nice;
    grid.append(svg("line", { x1: x(v), x2: x(v), y1: top - 6, y2: barsEnd }));
    const t = svg("text", { x: x(v), y: top - 10, "text-anchor": "middle" }); t.textContent = `$${v.toFixed(dp)}`; grid.append(t);
  }
  s.append(grid);
  opts.forEach((o, i) => {
    const y = top + i * rowH;
    const lab = svg("text", { class: "lbl", x: left - 10, y: y + rowH / 2 + 4, "text-anchor": "end" }); lab.textContent = o.name; s.append(lab);
    const w = Math.max(2, x(o.v) - left);
    const b = svg("rect", { class: `bar${o.layered ? " layered" : ""}`, x: left, y: y + 7, width: w, height: rowH - 14, rx: 4 });
    b.addEventListener("mousemove", (e) => showTip(e, `<b>${esc(o.name)}</b><br>${usd(o.v)} per call, ${usd(o.v * vol)} a month<br>${esc(o.note)}`));
    b.addEventListener("mouseleave", hideTip);
    s.append(b);
    const val = svg("text", { class: "val", x: left + w + 6, y: y + rowH / 2 + 4 }); val.textContent = usd(o.v); s.append(val);
  });
  const g = D.gates.cost_usd;
  s.append(svg("line", { class: "gate", x1: x(g), x2: x(g), y1: top - 4, y2: barsEnd + 8 }));
  const gl = svg("text", { class: "gate-label", x: x(g), y: barsEnd + 22, "text-anchor": "middle" }); gl.textContent = `Cost gate $${g} per call`; s.append(gl);
  box.append(s);
  // table
  const tb = $("#cost-table"); tb.textContent = "";
  tb.append(el("thead", {}, el("tr", {}, ["Option", "Per call", "Per month", "Per month (₹)", "Gate", "Notes"].map((h) => el("th", { scope: "col", text: h })))));
  const body = el("tbody");
  for (const o of opts) {
    const under = o.v <= g;
    body.append(el("tr", { class: o.layered ? "layered" : "" },
      el("td", { text: o.name }), el("td", { text: usd(o.v) }), el("td", { text: usd(o.v * vol) }),
      el("td", { text: `₹${Math.round(o.v * vol * fx).toLocaleString("en-IN")}` }),
      el("td", { class: under ? "under" : "over", text: under ? "✓ under" : "✕ over" }),
      el("td", { text: o.note, style: "text-align:left" })));
  }
  tb.append(body);
  $("#cost-note").textContent = `Per-call cost at ${len} minutes. Prices: Argon ${cm.gemini_4_argon.price_note}; Flash ${cm.gemini_flash_low.price_note}; Decision 1 ${cm.gemini_decision.price_note}; Voxtral ${cm.voxtral_bedrock.price_note}. The $0.005 gate is per call whatever its length, so long calls struggle to meet it. Decision 1 + signal screened in 89% of planted violations and escalated 4% of clean calls when its thresholds were cross-validated on this set; real calls will differ.`;
}

function initCost() {
  document.querySelectorAll("#cost-form input").forEach((i) => i.addEventListener("input", renderCost));
}

/* ---------------------------------------------------------------- how it was tested */
const TRAP_TARGETS = {  // which rules each kind of trap call imitates
  third_party_no_details: ["third_party_disclosure"],
  handoff_granted: ["human_handoff_refused"],
  announced_hold: ["dead_air"],
  factual_credit_report: ["threatening_language"],
  angry_loud_customer: ["abusive_language", "aggressive_tone"],
  long_multi_trap: ["threatening_language", "abusive_language", "human_handoff_refused", "aggressive_tone", "dead_air"],
};

function renderAbout() {
  const g = D.gates, S = D.scores;
  // rubric
  const planted = Object.fromEntries(rubric.map((r) => [r.id, D.calls.filter((c) => c.labels.some((l) => l.check === r.id)).length]));
  const traps = Object.fromEntries(rubric.map((r) => [r.id, D.calls.filter((c) => (TRAP_TARGETS[c.trap] || []).includes(r.id)).length]));
  const rt = $("#about-rubric"); rt.textContent = "";
  rt.append(el("thead", {}, el("tr", {}, ["Rule", "Breaks the rule when", "Working reference", "In the test set"].map((h) => el("th", { scope: "col", text: h })))));
  const rb = el("tbody");
  for (const r of rubric) {
    rb.append(el("tr", {},
      el("th", { scope: "row" }, CHECK_NAMES[r.id], el("small", { text: r.modality === "lexical" ? "judged from what is said" : "judged from how it sounds" })),
      el("td", { text: r.description }),
      el("td", { class: "ref", text: r.basis }),
      el("td", { class: "num" }, el("div", { text: `planted in ${planted[r.id]} calls` }),
        el("div", { class: "muted", text: traps[r.id] ? `${traps[r.id]} trap call${traps[r.id] > 1 ? "s" : ""}` : "no trap calls" }))));
  }
  rt.append(rb);

  // results against the gates
  const overallRecall = (sid) => {
    const pc = S[sid].per_check; let tp = 0, fn = 0;
    for (const c of Object.values(pc)) { tp += c.tp; fn += c.fn; }
    return tp / (tp + fn);
  };
  const mark = (ok, txt) => el("span", { class: ok ? "pass" : "fail" }, el("span", { "aria-hidden": "true", text: ok ? "✓ " : "✕ " }), txt);
  const tt = $("#about-results"); tt.textContent = "";
  tt.append(el("thead", {}, el("tr", {}, [
    "System", `Word violations caught (≥ ${pct(g.recall)})`, `Sound violations caught (≥ ${pct(g.recall)})`,
    `False alarms (≤ ${pct(g.fpr)})`, `Agreement (≥ ${pct(g.agreement)})`, "Traps fooled", `Cost per call (≤ $${g.cost_usd})`, "All four gates",
  ].map((h) => el("th", { scope: "col", text: h })))));
  const tb = el("tbody");
  for (const s of D.systems) {
    const x = S[s.id], wordsJudged = s.id !== "feature_rules";
    const all = overallRecall(s.id) >= g.recall && x.fpr <= g.fpr && x.agreement >= g.agreement && x.cost_usd <= g.cost_usd;
    tb.append(el("tr", {},
      el("th", { scope: "row", text: SHORT[s.id] }),
      el("td", {}, wordsJudged ? mark(x.recall_words >= g.recall, pct(x.recall_words)) : el("span", { class: "muted", text: "not judged" })),
      el("td", {}, mark(x.recall_sound >= g.recall, pct(x.recall_sound))),
      el("td", {}, mark(x.fpr <= g.fpr, pct(x.fpr, 1))),
      el("td", {}, mark(x.agreement >= g.agreement, pct(x.agreement))),
      el("td", { text: x.traps.replace("/", " of ") }),
      el("td", {}, mark(x.cost_usd <= g.cost_usd, usd(x.cost_usd))),
      el("td", {}, mark(all, all ? "pass" : "fail"))));
  }
  tt.append(tb);

  // rule by system
  const mt = $("#about-matrix"); mt.textContent = "";
  mt.append(el("thead", {}, el("tr", {}, el("th", { scope: "col", text: "Rule" }), D.systems.map((s) => el("th", { scope: "col", text: SHORT[s.id] })))));
  const mb = el("tbody");
  for (const r of rubric) {
    const tr = el("tr", {}, el("th", { scope: "row", text: CHECK_NAMES[r.id] }));
    for (const s of D.systems) {
      if (s.id === "feature_rules" && r.modality === "lexical") { tr.append(el("td", { class: "muted", text: "–" })); continue; }
      const q = S[s.id].per_check[r.id], P = q.tp + q.fn;
      const cls = q.tp === P ? "pass" : q.tp === 0 ? "fail" : "part";
      tr.append(el("td", {},
        el("span", { class: cls }, el("span", { "aria-hidden": "true", text: q.tp === P ? "✓ " : q.tp === 0 ? "✕ " : "◐ " }), `${q.tp} of ${P}`),
        q.fp ? el("span", { class: "fa", text: `${q.fp} false alarm${q.fp > 1 ? "s" : ""}` }) : null));
    }
    mb.append(tr);
  }
  mt.append(mb);

  // the test set
  const calls = D.calls, long = calls.filter((c) => c.length === "long"), withV = calls.filter((c) => c.labels.length);
  const nV = calls.reduce((a, c) => a + c.labels.length, 0), trapsN = calls.filter((c) => c.trap).length;
  const mins = calls.reduce((a, c) => a + c.duration, 0) / 60;
  const shortAvg = calls.filter((c) => c.length === "short").reduce((a, c) => a + c.duration, 0) / (calls.length - long.length);
  $("#about-testset").textContent =
    `${calls.length} calls, ${mins.toFixed(0)} minutes of audio: ${calls.length - long.length} short calls averaging ${mmss(shortAvg)} ` +
    `and ${long.length} long calls of ${mmss(Math.min(...long.map((c) => c.duration)))} to ${mmss(Math.max(...long.map((c) => c.duration)))}, ` +
    `whose violations mostly come in the second half. ${withV.length} calls carry ${nV} planted violations covering all ten rules; ` +
    `${calls.length - withV.length} have none, and ${trapsN} of those are traps. The lender, borrowers and loan details are fictional. ` +
    `Calls were rendered as two-channel audio (agent left, customer right) on a simulated 8 kHz phone line; the audio-only models heard a mono mix.`;
}

/* ---------------------------------------------------------------- boot */
let selectTab;
fetch("data.json")
  .then((r) => { if (!r.ok) throw new Error(`data.json returned ${r.status}`); return r.json(); })
  .then((d) => {
    D = d; rubric = d.rubric; modality = Object.fromEntries(rubric.map((r) => [r.id, r.modality]));
    byId = Object.fromEntries(d.calls.map((c) => [c.id, c]));
    initCalls(); initPlayground(); initCost(); renderAbout();
    selectTab = initTabs();
    document.querySelectorAll("[data-tab]").forEach((a) => a.addEventListener("click", (e) => {
      e.preventDefault(); const t = $("#" + a.dataset.tab); selectTab(t); t.scrollIntoView({ block: "start" });
    }));
  })
  .catch((e) => {
    const p = $("#load-error"); p.hidden = false;
    p.textContent = `The results didn't load (${e.message}). If you opened this file directly, serve the folder over HTTP instead, for example with "python3 -m http.server".`;
  });
