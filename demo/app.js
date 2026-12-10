// Strayline console: daily queue, incident detail, analyst feedback, pilot summary.
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const LABEL = { real_threat: "Real problem", unusual_but_fine: "Fine, I know what it is", false_alarm: "False alarm" };
const pct = (x) => `${(100 * x).toFixed(x < 0.01 ? 2 : 1)}%`;
// `strayline serve` sets a CSRF cookie and needs it echoed on every POST; the Mac app's console ignores it.
const csrf = () => (document.cookie.match(/(?:^|; )sl_csrf=([^;]+)/) || [])[1] || "";
const api = async (path, body) => {
  const r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf() }, body: JSON.stringify(body) } : {});
  if (r.status === 401) { location.href = "/"; return new Promise(() => {}); }  // signed out: back to the login
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};

let state = { days: [], day: null, rows: [], open: null, tab: "queue", mode: localStorage.getItem("sl_mode") || "simple" };

// A visible "working" block with a spinner and a running timer, for anything that takes more than a moment.
const working = (msg, sub = "") => `<div class="working" role="status"><span class="spin"></span><div><b>${msg}</b>
  <small>${sub ? sub + " · " : ""}<span class="elapsed" data-t0="${Date.now()}">0s</span></small></div></div>`;
setInterval(() => document.querySelectorAll(".elapsed").forEach((e) => (e.textContent = `${Math.round((Date.now() - +e.dataset.t0) / 1000)}s`)), 1000);

async function loadDays() {
  state.days = await api("api/days");
  $("#days").innerHTML = `<div class="side-head">Days checked</div>` + (state.days.length ? state.days.map((d) => `
    <button class="day ${d.day === state.day ? "on" : ""}" data-day="${esc(d.day)}">${esc(niceDay(d.day))}
      <small>${d.for_review ? `${d.for_review} to look at · ${d.labelled} answered` : "nothing to look at"}</small></button>`).join("") : `<p class="note">No reports yet.</p>`);
  document.querySelectorAll(".day").forEach((b) => (b.onclick = () => showDay(b.dataset.day)));
}

function firedBar(f) {
  const c = Math.round(100 * (f.classifier || 0)), a = Math.round(100 * (f.autoencoder || 0));
  return `<span class="bar" title="Red: attack classifier ${c}% · Blue: anomaly detector ${a}% of this device's alerts"><i style="width:${c / 2}%;background:var(--red)"></i><i style="width:${a / 2}%;background:var(--blue)"></i></span>`;
}

async function showDay(day) {
  state.tab = "queue"; setTab();
  state.day = day; state.open = null; closeDetail();
  await loadDays();
  const s = state.days.find((d) => d.day === day);
  state.rows = await api(`api/days/${day}`);
  history.replaceState(null, "", `#${day}`);
  if (state.mode === "simple") return showSimple(day, s);
  const real = s.label_counts.real_threat;
  $("#view").innerHTML = `
    <div class="row mode-row"><button class="link-btn" id="to-simple">← Back to the simple view</button></div>
    <div class="eyebrow">Daily queue · ${esc(day)}</div>
    <div class="stats">
      <div class="stat"><b>${s.connections.toLocaleString()}</b><span>connections</span></div>
      <div class="stat"><b>${s.alerts.toLocaleString()}</b><span>alerts (${pct(s.alert_rate)})</span></div>
      <div class="stat"><b>${s.incidents.toLocaleString()}</b><span>incidents</span></div>
      <div class="stat"><b>${s.for_review}</b><span>for review (${s.by_queue.volume} volume, ${s.by_queue["low-and-slow"]} low-and-slow)</span></div>
      <div class="stat" id="stat-labelled"><b>${s.labelled}/${s.for_review}</b><span>labelled · ${real} real</span></div>
    </div>
    ${s.onboarding_warning ? `<p class="note warn"><b>Onboarding warning:</b> ${esc(s.onboarding_warning)}.</p>` : ""}
    <div id="brief"></div>
    <p class="note">Thresholds ${esc(s.thresholds)}, aiming for ${pct(s.fpr_target)} of normal traffic. Ranked by alert volume, then the low-and-slow queue. These are leads for a person, not verdicts.</p>
    <table><thead><tr><th>#</th><th>Incident</th><th>Queue</th><th>Source</th><th class="hide-sm">Destinations</th><th>First seen</th><th class="num">Alerts</th><th class="hide-sm">Ports</th><th class="hide-sm" title="Red: the attack classifier (matches known attack patterns). Blue: the anomaly detector (unusual for this network). Longer = more of this device's alerts.">Fired by</th><th>AI report</th><th>Label</th></tr></thead>
    <tbody>${state.rows.map((c) => `<tr data-id="${esc(c.id)}">
      <td>${c.rank}</td><td class="nw">${esc(c.id)}</td><td><span class="pill q-${esc(c.queue)}">${esc(c.queue)}</span></td>
      <td class="nw">${esc(c.src)}${c.quarantined ? ` <span class="pill quar">quarantined</span>` : ""}</td><td class="hide-sm">${esc(c.dst)}</td><td>${esc(c.first_seen)}</td>
      <td class="num">${c.alerted_flows.toLocaleString()}</td><td class="hide-sm">${esc((c.top_dst_ports || []).slice(0, 3).join(", "))}</td>
      <td class="hide-sm">${firedBar(c.fired_by)}</td>
      <td>${c.verdict ? `<span class="pill verdict v-${esc(c.verdict)}">${esc(VERDICT[c.verdict] || c.verdict)}</span>` : `<button class="inv-row" data-id="${esc(c.id)}">Investigate</button>`}</td>
      <td>${c.feedback ? `<span class="pill l-${esc(c.feedback.label)}">${LABEL[c.feedback.label]}</span>` : ""}</td></tr>${moreRows(c)}`).join("")}</tbody></table>
    <p class="note legend"><b>Fired by:</b> <i style="background:var(--red)"></i>attack classifier (matches known attack patterns) <i style="background:var(--blue)"></i>anomaly detector (unusual for this network). The longer the color, the more of the device's alerts that model raised. <b>Investigate</b> has the AI write a case report on the device.</p>`;
  $("#to-simple").onclick = () => setMode("simple");
  document.querySelectorAll("tbody tr[data-id]").forEach((tr) => (tr.onclick = () => openIncident(tr.dataset.id)));
  document.querySelectorAll("tr.more-toggle").forEach((tr) => (tr.onclick = () => {
    document.querySelectorAll(`tr.more-item[data-src="${CSS.escape(tr.dataset.src)}"]`).forEach((r) => (r.hidden = !r.hidden));
  }));
  document.querySelectorAll(".inv-row").forEach((b) => (b.onclick = async (e) => {
    e.stopPropagation();
    b.disabled = true; b.innerHTML = `<span class="spin sm"></span>AI working…`;
    await openIncident(b.dataset.id);
    if (!state.open?.investigation) investigate();
  }));
  showBrief(day);
}


// ── Simple view (default): a plain answer, one card per device, three buttons. The table is the "technical view".
const PORT_NAMES = { 21: "file transfer (FTP)", 22: "remote login (SSH)", 23: "remote login (Telnet)", 2323: "remote login (Telnet)",
  25: "email sending", 53: "name lookups (DNS)", 80: "websites", 443: "websites", 8080: "websites", 123: "time sync",
  445: "Windows file sharing", 3389: "Remote Desktop", 1433: "databases", 3306: "databases", 5900: "screen sharing (VNC)" };
const SEVERITY = {
  act: { icon: "⚠", word: "Act now" }, look: { icon: "●", word: "Needs a look" },
  fine: { icon: "✓", word: "Probably fine" }, done: { icon: "✓", word: "Answered" },
};

function niceDay(d) {
  const t = new Date(d + "T12:00:00");
  return isNaN(t) ? d : t.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}
const plural = (n, one, many = one + "s") => `${n.toLocaleString()} ${n === 1 ? one : many}`;
function span(min) {
  if (!min || min < 1) return "in under a minute";
  if (min < 90) return `over ${plural(Math.round(min), "minute")}`;
  return `over about ${plural(Math.round(min / 60), "hour")}`;
}

// One sentence from the incident's own numbers; nothing the detector didn't measure.
function whatHappened(c) {
  const out = (c.direction || "").startsWith("ext");
  const who = out ? "A computer outside your network" : "This device";
  const targets = out ? plural(c.distinct_dst_hosts || 1, "device") + " on your network" : plural(c.distinct_dst_hosts || 1, "other address", "other addresses");
  const named = [...new Set((c.top_dst_ports || []).map((p) => PORT_NAMES[p]).filter(Boolean))].slice(0, 2);
  let s = `${who} made ${plural(c.alerted_flows, "suspicious connection")} to ${targets} ${span(c.duration_min)}, starting at ${esc(c.first_seen)}.`;
  if ((c.distinct_dst_ports || 0) >= 20) s += ` It tried ${c.distinct_dst_ports} different services${named.length ? `, mostly ${named.join(" and ")}` : ""}.`;
  else if (named.length) s += ` Mostly ${named.join(" and ")}.`;
  return s;
}
const whyFlagged = (c) => (c.fired_by?.classifier || 0) >= 0.5
  ? "Its traffic matches patterns of known attacks."
  : "Its traffic is unlike this network's normal traffic. It doesn't match a known attack.";

function severity(c) {
  if (c.feedback || c.quarantined) return "done";
  if (c.verdict === "likely_compromised") return "act";
  if (c.verdict === "likely_benign") return "fine";
  return "look";
}
function answered(c) {
  if (c.quarantined) return "You chose to block this device.";
  if (c.feedback) return `You answered: ${LABEL[c.feedback.label]}.`;
  return "";
}

async function showSimple(day, s) {
  // One card per device: its biggest incident speaks for it; the rest are counted.
  const devs = [];
  for (const c of state.rows) {
    const d = devs.find((x) => x.src === c.src);
    if (d) d.others.push(c); else devs.push({ src: c.src, top: c, others: [] });
  }
  let brief = null;
  try { brief = await api(`api/days/${day}/brief`); } catch { /* no daily agent run (or the website demo) */ }
  const aiSays = {};
  if (brief && brief.day) {
    for (const i of brief.needs_human || []) aiSays[i.incident] = { text: `The AI looked at this and wants a person to check it. ${i.reason || ""}`, cls: "look" };
    for (const i of brief.suggest_clear || []) aiSays[i.incident] = { text: `The AI thinks this is probably fine. ${i.reason || ""}`, cls: "fine" };
  }
  const open = devs.filter((d) => severity(d.top) !== "done");
  const urgent = open.filter((d) => severity(d.top) === "act").length;
  const head = !devs.length ? { cls: "ok", icon: "✓", text: "Nothing needs a look." }
    : urgent ? { cls: "act", icon: "⚠", text: `Act now: ${urgent === 1 ? "a device looks" : `${urgent} devices look`} compromised.` }
    : open.length ? { cls: "look", icon: "●", text: `${plural(open.length, "device needs", "devices need")} a look.` }
    : { cls: "ok", icon: "✓", text: "You've answered everything for this day." };
  $("#view").innerHTML = `
    <div class="answer-head ${head.cls}" role="status"><span class="sev-icon" aria-hidden="true">${head.icon}</span>
      <div><h1>${head.text}</h1><p>${esc(niceDay(day))}: Strayline checked ${s.connections.toLocaleString()} connections on your network.
      ${devs.length ? "Each card below is one device. Start at the top." : "No device behaved unusually enough to show you."}</p></div></div>
    ${s.onboarding_warning ? `<p class="note warn"><b>Setup warning:</b> ${esc(s.onboarding_warning)}.</p>` : ""}
    <div class="devs">${devs.map((d) => devCard(d, aiSays[d.top.id])).join("")}</div>
    <div class="row mode-row"><button class="link-btn" id="to-detail">Technical view (for IT staff) →</button></div>`;
  $("#to-detail").onclick = () => setMode("detail");
  document.querySelectorAll("[data-act]").forEach((b) => (b.onclick = (e) => { e.preventDefault(); devAction(b.dataset.act, b.dataset.id, b); }));
}

function devCard(d, ai) {
  const c = d.top, sev = severity(c), S = SEVERITY[sev];
  const verdict = c.verdict ? `<p><b>Strayline's AI says:</b> ${esc(VERDICT[c.verdict] || c.verdict)}. <a href="#" data-act="open" data-id="${esc(c.id)}">Read the report</a></p>` : "";
  return `<article class="dev dev-${sev}" aria-label="Device ${esc(c.src)}">
    <div class="dev-top"><span class="sev sev-${sev}"><span aria-hidden="true">${S.icon}</span> ${S.word}</span>
      <h2>Device ${esc(c.src)}</h2></div>
    <p class="what">${whatHappened(c)}${d.others.length ? ` It did something similar ${plural(d.others.length, "more time")} that day.` : ""}</p>
    <p class="why">${whyFlagged(c)}</p>
    ${verdict}
    ${ai && !c.verdict ? `<p class="ai-says">${esc(ai.text)}</p>` : ""}
    ${answered(c) ? `<p class="done-note">${answered(c)}</p>` : ""}
    <div class="dev-actions">
      <button class="primary" data-act="look" data-id="${esc(c.id)}">${c.verdict ? "Look closer" : "Look closer (AI investigates)"}</button>
      ${c.feedback ? "" : `<button data-act="fine" data-id="${esc(c.id)}">It's fine</button>`}
      ${c.quarantined ? "" : `<button class="danger" data-act="block" data-id="${esc(c.id)}">Block it…</button>`}
    </div></article>`;
}

async function devAction(act, id, btn) {
  if (act === "fine") {
    btn.disabled = true;
    try {
      await api("api/feedback", { day: state.day, id, label: "unusual_but_fine", note: "Marked fine in the simple view", minutes: "" });
      return showDay(state.day);
    } catch (e) { btn.disabled = false; alert(e.message); return; }
  }
  await openIncident(id);
  if (act === "look" && !state.open?.investigation && $("#inv-go")) investigate();
  if (act === "block") $("#quar")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function setMode(m) {
  state.mode = m; localStorage.setItem("sl_mode", m);
  if (state.day) showDay(state.day);
}

// The daily agent's morning brief (daily.py) above the queue. Missing on days the agent did not run, and in the
// static website demo, whose shim has no brief: then the panel stays empty.
async function showBrief(day) {
  let b;
  try { b = await api(`api/days/${day}/brief`); } catch { return; }
  if (!b || !b.day || state.day !== day) return;
  const when = (i) => (i.seen_before && i.seen_before.length ? `also flagged ${i.seen_before.map(esc).join(", ")}` : "new today");
  const done = (i) => (i.feedback ? `<span class="pill l-${esc(i.feedback.label)}">${LABEL[i.feedback.label]}</span>` : "");
  const item = (i, extra = "") => `<li><a href="#" class="brief-open" data-id="${esc(i.incident)}">${esc(i.device)}</a>
    <small>${esc(i.incident)} · ${when(i)}</small> ${done(i)}<div>${esc(i.reason || "")}</div>${i.members ? `<div><small>${esc(i.group)}: ${i.members.map(esc).join(", ")}</small></div>` : ""}${extra}</li>`;
  const list = (title, items, cls, render = item) => (items.length ? `<div class="brief-sec ${cls}"><b>${title} (${items.length})</b><ul>${items.map((i) => render(i)).join("")}</ul></div>` : "");
  // "Confirm cleared" saves the analyst's own label; until then the suggestion changes nothing (see daily.py).
  const clearItem = (i) => item(i, i.feedback ? "" : `<button class="brief-clear" data-id="${esc(i.incident)}" data-reason="${esc(i.reason || "")}">Confirm cleared</button>`);
  $("#brief").innerHTML = `<div class="brief">
    <div class="eyebrow">Morning brief · AI first pass</div>
    ${b.health.length ? `<div class="brief-sec warn"><b>Check the data first</b><ul>${b.health.map((h) => `<li>${esc(h)}</li>`).join("")}</ul></div>` : ""}
    ${b.ai_note ? `<p class="note">${esc(b.ai_note)}</p>` : ""}
    ${list("Not investigated: look at these yourself", b.not_investigated, "warn")}
    ${list("Needs a human", b.needs_human, "human")}
    ${list("Suggested to clear", b.suggest_clear, "clear", clearItem)}
    ${!b.needs_human.length && !b.suggest_clear.length && !b.not_investigated.length ? `<p class="note">Nothing was queued today.</p>` : ""}
    <p class="note">Written by ${esc(b.model)}. Nothing is cleared until you confirm it; the queue below is unchanged.</p></div>`;
  document.querySelectorAll(".brief-open").forEach((a) => (a.onclick = (e) => { e.preventDefault(); openIncident(a.dataset.id); }));
  document.querySelectorAll(".brief-clear").forEach((btn) => (btn.onclick = async () => {
    btn.disabled = true;
    try {
      await api("api/feedback", { day, id: btn.dataset.id, label: "unusual_but_fine",
        note: `Confirmed the daily agent's suggestion: ${btn.dataset.reason}`, minutes: "" });
      await showDay(day);  // refreshes the labelled count, the queue's label column and this panel
    } catch (err) { btn.disabled = false; alert(err.message); }
  }));
}

// A device's incidents left out of the queue (one busy device may fill only a few rows): one line, click to list them.
function moreRows(c) {
  if (!c.more || !c.more.length) return "";
  const n = c.more.length;
  return `<tr class="more-toggle" data-src="${esc(c.src)}"><td></td><td colspan="10" class="note">+${n} more from ${esc(c.src)} not in the queue (click to show)</td></tr>` +
    c.more.map((m) => `<tr class="more-item" data-id="${esc(m.id)}" data-src="${esc(c.src)}" hidden><td></td><td class="nw">${esc(m.id)}</td><td><span class="pill">not queued</span></td><td class="nw">${esc(c.src)}</td><td class="hide-sm"></td><td>${esc(m.first_seen)}</td><td class="num">${(m.alerted_flows || 0).toLocaleString()}</td><td colspan="4"></td></tr>`).join("");
}

function closeDetail() {
  $("#detail").hidden = true; $("main").classList.remove("with-detail");
  document.querySelectorAll("tbody tr").forEach((t) => t.classList.remove("on"));
}

async function openIncident(id) {
  if (state.open?.id !== id) {
    $("#detail").innerHTML = working("Opening the case…");
    $("#detail").hidden = false; $("main").classList.add("with-detail");
  }
  const c = await api(`api/days/${state.day}/${encodeURIComponent(id)}`);
  state.open = c;
  document.querySelectorAll("tbody tr").forEach((t) => t.classList.toggle("on", t.dataset.id === id));
  const fb = c.feedback || {};
  const feats = (c.unusual_features || []).map((f) => `<tr><td>${esc(f.feature)}</td><td class="num">${f.deviation_sd}</td><td class="num">${esc(f.typical_here)}</td><td class="num">${esc(f.typical_normal)}</td></tr>`).join("");
  const protos = Object.entries(c.protocols || {}).map(([p, n]) => `${{ 6: "TCP", 17: "UDP", 1: "ICMP" }[p] || p}: ${n}`).join(", ");
  $("#detail").innerHTML = `
    <button class="close" title="Close" aria-label="Close">×</button>
    <h2>Device ${esc(c.src)}</h2>
    <p class="what">${whatHappened(c)}</p>
    <p class="why">${whyFlagged(c)}</p>
    <h3>What the AI found</h3>
    <div id="inv">${invHTML(c.investigation, c)}</div>
    <h3>Your answer</h3>
    <div class="fb">${Object.entries(LABEL).map(([k, v]) => `<button data-l="${k}" class="${fb.label === k ? "on" : ""}">${v}</button>`).join("")}</div>
    <textarea id="fb-note" placeholder="Optional note: what you checked, what it was">${esc(fb.note || "")}</textarea>
    <div class="row"><label class="note" for="fb-min">Minutes spent</label><input id="fb-min" type="number" min="0" step="0.5" value="${esc(fb.minutes ?? "")}"><span id="fb-saved" class="saved"></span></div>
    <h3>Block this device</h3>
    <div id="quar">${quarHTML(c)}</div>
    <h3>Ask a question</h3>
    <div class="ask"><input id="ask-q" placeholder="For example: is this worth worrying about? What should I check first?">
    <div class="row"><button id="ask-go">Ask the AI</button><span class="note">${aiNote(c)}</span></div>
    <div id="ask-out"></div></div>
    <details class="tech"><summary>Technical details (for IT staff)</summary>
    <p class="note">${esc(c.id)} · ${esc(c.queue || "not queued")} · ${esc(state.day)} · ${esc(c.src)} → ${esc(c.dst)}</p>
    <dl>
      <dt>Direction</dt><dd>${esc(c.direction)}</dd>
      <dt>First seen</dt><dd>${esc(c.first_seen)} for ${c.duration_min} min</dd>
      <dt>Alerted flows</dt><dd>${c.alerted_flows.toLocaleString()} (${c.flows_per_min}/min)</dd>
      <dt>Targets</dt><dd>${c.distinct_dst_hosts} hosts, ${c.distinct_dst_ports} ports (top: ${esc((c.top_dst_ports || []).join(", "))})</dd>
      <dt>Protocols</dt><dd>${esc(protos)}</dd>
      <dt>Fired by</dt><dd>${firedBar(c.fired_by)} <span style="color:var(--red)">attack classifier ${pct(c.fired_by.classifier)}</span>, <span style="color:var(--blue)">anomaly detector ${pct(c.fired_by.autoencoder)}</span></dd>
      <dt>Looks like</dt><dd>${esc(Object.keys(c.nearest_known_class || {})[0] || "-")}</dd>
    </dl>
    <p class="note">Most unusual vs. this site's normal:</p>
    <table><thead><tr><th>Feature</th><th class="num">SD</th><th class="num">Here</th><th class="num">Normal</th></tr></thead><tbody>${feats}</tbody></table>
    ${c.zeek_uids ? `<p class="note">Zeek uids to pull the raw lines (first ${c.zeek_uids.length}): <code>${esc(c.zeek_uids.slice(0, 5).join(" "))}${c.zeek_uids.length > 5 ? " …" : ""}</code></p>` : ""}
    </details>`;
  $("#detail").hidden = false; $("main").classList.add("with-detail");
  $(".close").onclick = closeDetail;
  document.querySelectorAll(".fb button").forEach((b) => (b.onclick = () => save(b.dataset.l)));
  $("#ask-go").onclick = askAI;
  wireQuar();
  wireInv();
}

const VERDICT = { likely_compromised: "Likely compromised", suspicious: "Suspicious", likely_benign: "Likely benign" };
const REC = { quarantine: "Block it", watch: "Keep watching", close: "Nothing to do" };

function aiNote(c) {
  const ai = c.ai || { label: "local AI", local: true, on: true };
  if (!ai.on) return "No AI is set up yet: choose one in Settings › AI.";
  return ai.local ? `Uses ${esc(ai.label)}. Nothing leaves this machine.` : `Uses ${esc(ai.label)}. Sends only this case's pseudonymized summary, never raw logs or real addresses.`;
}

function checkBadge(ch) {
  if (!ch) return "";
  return ch.status === "checked"
    ? `<span class="pill check-ok" title="Every number and host matches the evidence, and a second AI read found no problems">Checked</span>`
    : `<span class="pill check-no" title="${ch.second_check ? "The checks found problems; read the evidence before acting" : "The second AI check could not run"}">Unverified</span>`;
}

function invHTML(inv, c) {
  if (!inv) return `<div class="row"><button id="inv-go" class="qbtn">Have the AI investigate</button></div>
    <p class="note">The AI reads everything this device did today and in the past, compares it with the rest of your network, and writes a short report. ${aiNote(c)}</p>`;
  const r = inv.report;
  return `<div class="case v-${esc(r.verdict)}">
      <div class="row"><span class="pill verdict">${esc(VERDICT[r.verdict] || r.verdict)}</span><span class="note">${esc(r.confidence)} confidence</span>${checkBadge(inv.check)}</div>
      ${inv.check && inv.check.problems.length ? `<details><summary class="note">Why unverified (${inv.check.problems.length})</summary><ul class="steps">${inv.check.problems.map((p) => `<li>${esc(p)}</li>`).join("")}</ul></details>` : ""}
      <p class="sum">${esc(r.summary)}</p>
      <ul>${(r.what_happened || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
      <p><b>Recommendation: ${esc(REC[r.recommendation] || r.recommendation)}.</b> ${esc(r.why)}</p>
      <p class="note"><b>Check next:</b> ${esc(r.next_check)}</p>
      ${r.capped ? `<p class="note">The AI leaned toward quarantine; Strayline lowered it because no strong warning sign supports cutting this device off.</p>` : ""}
      <details><summary class="note">Warning signs found (${(inv.evidence.signals || []).length})</summary><ul class="steps">${(inv.evidence.signals || []).map((s) => `<li><b>${esc(s.strength)}</b>: ${esc(s.text)}</li>`).join("")}</ul></details>
      ${r.recommendation === "quarantine" && c.can_quarantine && !c.quarantine ? `<div class="row"><button id="inv-quar" class="qbtn danger">Block it (recommended)</button></div>` : ""}
      <details><summary class="note">What it checked</summary><ol class="steps">${inv.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol></details>
      <div class="row"><span class="note">${esc(inv.model)} · ${inv.seconds}s · ${esc(inv.at.replace("T", " "))}</span><button id="inv-go" class="copy">Re-run</button></div>
    </div>`;
}

function wireInv() {
  const go = $("#inv-go"), q = $("#inv-quar");
  if (go) go.onclick = investigate;
  if (q) q.onclick = () => quarantine("quarantine");
}

async function investigate() {
  const box = $("#inv"), c = state.open;
  box.innerHTML = working("AI is investigating this device…", `Gathering ${esc(c.src)}'s incidents, history and activity, then writing the report with ${esc(c.ai?.label || "the AI")}. Usually under a minute`);
  box.scrollIntoView({ block: "nearest", behavior: "smooth" });
  const rowBtn = document.querySelector(`.inv-row[data-id="${CSS.escape(c.id)}"]`);
  if (rowBtn) { rowBtn.disabled = true; rowBtn.innerHTML = `<span class="spin sm"></span>AI working…`; }
  try {
    c.investigation = await api("api/investigate", { day: state.day, id: c.id });
    const cell = document.querySelector(`.inv-row[data-id="${CSS.escape(c.id)}"]`)?.parentElement;
    const v = c.investigation.report.verdict;
    if (cell) cell.innerHTML = `<span class="pill verdict v-${esc(v)}">${esc(VERDICT[v] || v)}</span>`;
    if (state.open !== c) return;
    box.innerHTML = invHTML(c.investigation, c);
  } catch (e) {
    box.innerHTML = invHTML(c.investigation, c) + `<p class="note err-note">${esc(e.message)}</p>`;
    const rb = document.querySelector(`.inv-row[data-id="${CSS.escape(c.id)}"]`);
    if (rb) { rb.disabled = false; rb.textContent = "Investigate"; }
  }
  wireInv();
}

function rulesHTML(rules) {
  return Object.entries(rules).map(([fw, cmd]) => `<div class="rule"><div class="row"><b>${esc(fw)}</b>
    <button class="copy" data-cmd="${esc(cmd)}">Copy</button></div><pre>${esc(cmd)}</pre></div>`).join("");
}

function quarHTML(c, rules) {
  if (!c.can_quarantine) return `<p class="note">Start the console with <code>--state</code> (the pilot's state folder) to quarantine devices.</p>`;
  if (c.quarantine) return `<p><span class="pill quar">quarantined</span> ${esc(c.src)} since ${esc(c.quarantine.at.replace("T", " "))}</p>
    ${rules ? `<p class="note">Apply one of these on the firewall in front of this device:</p>${rulesHTML(rules)}` : ""}
    <div class="row"><button id="q-release" class="qbtn">Release device</button></div>
    ${c.release_rules && !rules ? `<details><summary class="note">Commands to undo the block</summary>${rulesHTML(c.release_rules)}</details>` : ""}`;
  return `${rules ? `<p class="saved">Released. Undo the block with one of these:</p>${rulesHTML(rules)}` : ""}
    <div class="row"><button id="q-go" class="qbtn danger">Block this device…</button></div>
    <p class="note">Strayline does not block anything itself. This records your decision and gives your IT person the exact firewall rule to cut ${esc(c.src)} off. A firewall only blocks traffic that passes through it; to stop it reaching devices on the same network, also turn off its switch port or Wi-Fi access.</p>`;
}

function wireQuar(rules) {
  document.querySelectorAll("#quar .copy").forEach((b) => (b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.cmd); b.textContent = "Copied"; } catch { b.textContent = "Select and copy"; }
  }));
  const go = $("#q-go"), rel = $("#q-release");
  if (go) go.onclick = () => quarantine("quarantine");
  if (rel) rel.onclick = () => quarantine("release");
}

async function quarantine(action) {
  const c = state.open;
  if (!confirm(action === "quarantine" ? `Quarantine ${c.src}? This records the decision and shows the block rules.` : `Release ${c.src}?`)) return;
  try {
    const r = await api("api/quarantine", { day: state.day, id: c.id, action, note: $("#fb-note").value });
    c.quarantine = action === "quarantine" ? r : null;
    if (action === "quarantine") c.release_rules = null;
    $("#quar").innerHTML = quarHTML(c, r.rules);
    wireQuar();
    if (c.investigation) { $("#inv").innerHTML = invHTML(c.investigation, c); wireInv(); }
    if (action === "quarantine") $("#quar").scrollIntoView({ behavior: "smooth", block: "start" });
    state.rows.forEach((row) => { if (row.src === c.src) row.quarantined = action === "quarantine"; });
    if (state.mode === "simple") showSimple(state.day, state.days.find((d) => d.day === state.day));
    document.querySelectorAll("tbody tr").forEach((tr) => {
      const row = state.rows.find((x) => x.id === tr.dataset.id);
      if (row && row.src === c.src) tr.children[3].innerHTML = esc(row.src) + (row.quarantined ? ` <span class="pill quar">quarantined</span>` : "");
    });
  } catch (e) { $("#quar").insertAdjacentHTML("beforeend", `<p class="note">${esc(e.message)}</p>`); }
}

async function save(label) {
  const c = state.open;
  try {
    await api("api/feedback", { day: state.day, id: c.id, label, note: $("#fb-note").value, minutes: $("#fb-min").value });
    document.querySelectorAll(".fb button").forEach((b) => b.classList.toggle("on", b.dataset.l === label));
    $("#fb-saved").textContent = "Saved";
    const row = state.rows.find((r) => r.id === c.id);
    if (row) row.feedback = { label };
    const tr = document.querySelector(`tbody tr[data-id="${CSS.escape(c.id)}"] td:last-child`);
    if (tr) tr.innerHTML = `<span class="pill l-${label}">${LABEL[label]}</span>`;
    await loadDays();
    const s = state.days.find((d) => d.day === state.day);
    if (s && $("#stat-labelled")) $("#stat-labelled").innerHTML = `<b>${s.labelled}/${s.for_review}</b><span>labelled · ${s.label_counts.real_threat} real</span>`;
    if (s && state.mode === "simple") { state.rows = await api(`api/days/${state.day}`); showSimple(state.day, s); }
  } catch (e) { $("#fb-saved").textContent = e.message; }
}

async function askAI() {
  const out = $("#ask-out"), btn = $("#ask-go");
  btn.disabled = true; out.innerHTML = working("AI is thinking…", `Answering from this case's details with ${esc(state.open.ai?.label || "the AI")}`);
  try {
    const r = await api("api/ask", { day: state.day, id: state.open.id, question: $("#ask-q").value });
    out.innerHTML = `<div class="answer">${esc(r.text)}</div>${r.model ? `<p class="note">${esc(r.model)} · ${r.seconds}s${state.open.ai?.local === false ? " · sent only this case's summary" : " · nothing left this machine"}</p>` : ""}`;
  } catch (e) { out.innerHTML = `<p class="note">${esc(e.message)}</p>`; }
  btn.disabled = false;
}

async function showSummary() {
  state.tab = "summary"; setTab(); closeDetail();
  const rows = await api("api/summary");
  const cell = (q) => q.sent ? `${q.labelled}/${q.sent} labelled · <b>${q.real_threat}</b> real, ${q.unusual_but_fine} unusual, ${q.false_alarm} false` : "-";
  const tot = rows.reduce((a, r) => { for (const q of ["volume", "low-and-slow"]) { a.sent += r.queues[q].sent; a.lab += r.queues[q].labelled; a.real += r.queues[q].real_threat; a.fine += r.queues[q].unusual_but_fine; } a.min += r.analyst_minutes || 0; return a; }, { sent: 0, lab: 0, real: 0, fine: 0, min: 0 });
  $("#view").innerHTML = `
    <div class="eyebrow">Pilot summary · ${rows.length} days</div>
    <div class="stats">
      <div class="stat"><b>${rows.length ? Math.round(tot.sent / rows.length) : 0}</b><span>for review per day</span></div>
      <div class="stat"><b>${tot.lab}/${tot.sent}</b><span>labelled</span></div>
      <div class="stat"><b>${tot.lab ? pct((tot.real + tot.fine) / tot.lab) : "-"}</b><span>worth a look (real + unusual)</span></div>
      <div class="stat"><b>${tot.real}</b><span>real threats</span></div>
      <div class="stat"><b>${tot.min ? Math.round(tot.min) : "-"}</b><span>analyst minutes</span></div>
    </div>
    <table><thead><tr><th>Day</th><th class="num">Connections</th><th class="num">Alert rate</th><th class="num">Incidents</th><th>Volume queue</th><th>Low-and-slow queue</th><th class="num">Minutes</th></tr></thead>
    <tbody>${rows.map((r) => `<tr data-day="${esc(r.day)}"><td>${esc(r.day)}</td><td class="num">${r.connections.toLocaleString()}</td><td class="num">${pct(r.alert_rate)}</td><td class="num">${r.incidents.toLocaleString()}</td><td>${cell(r.queues.volume)}</td><td>${cell(r.queues["low-and-slow"])}</td><td class="num">${r.analyst_minutes ?? "-"}</td></tr>`).join("")}</tbody></table>
    <p class="note">Precision comes from these labels. Recall comes from authorized test scans: check that each one shows up in that day's queue.</p>`;
  document.querySelectorAll("tbody tr").forEach((tr) => (tr.onclick = () => showDay(tr.dataset.day)));
}

function setTab() {
  $("#tab-queue").classList.toggle("on", state.tab === "queue");
  $("#tab-summary").classList.toggle("on", state.tab === "summary");
}
$("#tab-queue").onclick = () => state.days.length && showDay(state.day || state.days[0].day);
$("#tab-summary").onclick = showSummary;

(async () => {
  await loadDays();
  const [want, inc] = decodeURIComponent(location.hash.slice(1)).split("/");  // #YYYY-MM-DD or #YYYY-MM-DD/INC-0001
  if (state.days.length) {
    await showDay(state.days.some((d) => d.day === want) ? want : state.days[0].day);
    if (inc && state.rows.some((r) => r.id === inc)) openIncident(inc);
  }
  else $("#view").innerHTML = `<p class="empty">No daily reports in this folder yet. Run <code>strayline_pilot.py run</code> first.</p>`;
})();
