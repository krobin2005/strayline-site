// Demo tour: steps through the console's features on the recorded data. Loaded after app.js,
// so it can call the console's own functions (showDay, openIncident, investigate, showSummary).
(function () {
  const TOUR_DAY = "2018-05-13";
  // Inside the Mac app (demo network) the app sets window.STRAYLINE_APP; on the website it's absent.
  const APP = window.STRAYLINE_APP || null;
  const firstCard = () => document.querySelector("#view .dev");
  // Each step sets up what it shows, so Back works from any step. The tour walks the simple view.
  const day = async () => {
    if (state.mode !== "simple") { state.mode = "simple"; localStorage.setItem("sl_mode", "simple"); }
    if (state.tab !== "queue" || state.day !== TOUR_DAY || !firstCard()) await showDay(state.days.some((d) => d.day === TOUR_DAY) ? TOUR_DAY : state.days[0].day);
  };
  const open = async () => { await day(); const b = firstCard()?.querySelector("[data-act=look]"); if (b && state.open?.id !== b.dataset.id) await openIncident(b.dataset.id); };
  const STEPS = [
    { el: ".answer-head", text: "Each morning Strayline checks the day before and answers one question first: does anything need a look? This demo is 5 days of a real smart-device network, with one device infected by Mirai-style malware." + (APP ? " Everything you do here stays in the demo." : ""),
      go: day },
    { el: () => firstCard(), text: "Each card is one device. It says what the device did in plain words, why Strayline flagged it, and what the AI concluded. The most urgent device is at the top.", go: day },
    { el: () => firstCard()?.querySelector(".dev-actions"), text: "Three choices. Look closer has the AI investigate and explain. It's fine tells Strayline to stop flagging this device. Block it gives your IT person the firewall rule to cut it off.", go: day },
    { el: "#inv", text: "Look closer: the AI reads everything the device did, compares it with the rest of the network and writes a short report with a recommendation. " + (APP ? "Here it shows the report it already wrote." : "Here it replays the report it wrote on a laptop (about 6 s, nothing sent to the cloud)."),
      go: async () => { await open(); if (!state.open?.investigation && document.querySelector("#inv-go")) await investigate(); } },
    { el: ".fb", text: "Your answer: tell Strayline what it was. Devices you call fine stop being flagged; real problems stay out of what Strayline considers normal.", go: open },
    { el: "#quar", text: "Block it: Strayline doesn't block anything itself. It records your decision and gives the exact rule for your firewall (pf, iptables, nftables or Cisco ACL). Try it: nothing in the demo is saved.", go: open },
    { el: "#days", text: "Past days are on the left. A day with nothing to look at says so.", go: day },
    { el: null, text: APP ? "That's the demo. Next, point Strayline at your own network's logs: it learns your normal and gives you this same short answer each day. IT staff can switch to the technical view at the bottom of the page." : "That's the tour. Click around: Look closer, It's fine and Block it all work here, and nothing is saved. IT staff can switch to the technical view at the bottom of the page." },
  ];

  let i = -1, card = null, busy = false;
  const css = document.createElement("style");
  css.textContent = `
    .tour-btn { color: var(--ink) !important; box-shadow: 0 0 0 1px var(--blue) !important; }
    .tour-hl { outline: 3px solid var(--red) !important; outline-offset: 3px; border-radius: 6px; }
    .tour { position: fixed; z-index: 50; left: 16px; bottom: 16px; width: min(340px, calc(100vw - 32px)); background: var(--card);
      border: 1px solid var(--line); border-radius: 10px; box-shadow: 0 8px 28px rgba(0,0,0,.18); padding: 14px 16px; font-size: 14px; line-height: 1.45; }
    .tour .n { font: 12px var(--mono); color: var(--muted); }
    .tour p { margin: 6px 0 12px; }
    .tour .row { display: flex; gap: 8px; justify-content: flex-end; }
    .tour button { font: inherit; padding: 5px 12px; border-radius: 6px; border: 1px solid var(--line); background: none; cursor: pointer; color: var(--ink); }
    .tour button.primary { background: var(--blue); border-color: var(--blue); color: #fff; }
    .tour button:disabled { opacity: .5; cursor: default; }`;
  document.head.appendChild(css);

  const find = (s) => (typeof s.el === "function" ? s.el() : s.el && document.querySelector(s.el));
  const clear = () => document.querySelectorAll(".tour-hl").forEach((e) => e.classList.remove("tour-hl"));
  function end() { clear(); card?.remove(); card = null; i = -1; }

  // Inside the website's iframe, scrollIntoView also scrolls the page around it: put that back at once.
  function reveal(el) {
    let keep = null;
    try { if (window.top !== window) keep = [parent.scrollX, parent.scrollY]; } catch (e) { /* other origin: leave it */ }
    el.scrollIntoView({ behavior: keep ? "instant" : "smooth", block: el.offsetHeight > innerHeight * 0.6 ? "start" : "center" });
    if (keep) parent.scrollTo({ left: keep[0], top: keep[1], behavior: "instant" });
  }

  async function show(n, auto = false) {
    if (busy || n < 0 || n >= STEPS.length) return;
    busy = true; i = n; clear();
    const s = STEPS[n];
    render(s, true);
    try { if (s.go) await s.go(); } catch (e) { /* a failed step still shows its text */ }
    const el = find(s);
    if (el) { el.classList.add("tour-hl"); if (!auto) reveal(el); }
    busy = false; render(s, false, auto);
  }

  function render(s, loading, auto = false) {
    if (!card) { card = document.createElement("div"); card.className = "tour"; card.setAttribute("role", "dialog"); card.setAttribute("aria-label", "Demo tour"); document.body.appendChild(card); }
    const last = i === STEPS.length - 1;
    card.innerHTML = `<div class="n">Tour · ${i + 1} of ${STEPS.length}</div><p>${s.text}</p>
      <div class="row"><button data-a="end">${last ? "Close" : "Skip"}</button>${i > 0 ? `<button data-a="back"${loading ? " disabled" : ""}>Back</button>` : ""}
      ${last ? (APP ? `<button data-a="mine" class="primary">Set up my network</button>` : "") : `<button data-a="next" class="primary"${loading ? " disabled" : ""}>Next</button>`}</div>`;
    card.querySelector('[data-a="end"]').onclick = end;
    card.querySelector('[data-a="back"]')?.addEventListener("click", () => show(i - 1));
    card.querySelector('[data-a="next"]')?.addEventListener("click", () => show(i + 1));
    card.querySelector('[data-a="mine"]')?.addEventListener("click", () => webkit.messageHandlers.strayline.postMessage({ action: "addNetwork" }));
    if (!loading && !auto) card.querySelector(last ? (APP ? '[data-a="mine"]' : '[data-a="end"]') : '[data-a="next"]').focus({ preventScroll: true });
  }

  document.addEventListener("keydown", (e) => { if (card && e.key === "Escape") end(); });
  const btn = document.createElement("button");
  btn.className = "tour-btn"; btn.textContent = "Take the tour";
  btn.onclick = () => show(0);
  document.querySelector("header nav").appendChild(btn);

  // Start on step 1 once the console has loaded, unless the link opens a specific incident.
  if (APP ? APP.autostart : !location.hash.includes("/")) (async () => {
    for (let t = 0; t < 50 && !document.querySelector("#view .answer-head"); t++) await new Promise((r) => setTimeout(r, 100));
    if (i < 0) show(0, true);
  })();
})();
