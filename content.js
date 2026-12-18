// Orchestrator: panel UI, transcript -> storyboard generation planned from the playhead
// (small slices first), start-up overview, and a 5 Hz loop driving the renderer from video.currentTime.
(() => {
  if (window.__lvContent) return;
  window.__lvContent = true;
  const { Renderer, LAYOUTS, bridge, getTranscript, getDisplayTranscript } = window.LV;

  const CSS = `
  :host{all:initial}
  .panel{position:fixed;z-index:2147483000;top:80px;right:24px;width:440px;height:430px;min-width:300px;min-height:300px;
    display:flex;flex-direction:column;background:rgba(17,19,26,.94);color:#e6e9f2;border:1px solid rgba(255,255,255,.09);
    border-radius:14px;box-shadow:0 18px 50px rgba(0,0,0,.45);font:13px/1.35 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;
    overflow:hidden;resize:both;backdrop-filter:blur(8px)}
  .panel.min{height:auto!important;min-height:0;resize:none}
  .panel.min .body{display:none}
  .hdr{display:flex;align-items:center;gap:8px;padding:8px 10px;cursor:move;user-select:none;border-bottom:1px solid rgba(255,255,255,.06)}
  .dot{width:9px;height:9px;border-radius:50%;background:#f7768e;box-shadow:0 0 8px #f7768e}
  .dot.ok{background:#9ece6a;box-shadow:0 0 8px #9ece6a}
  .name{font-weight:650;letter-spacing:.2px}
  .status{flex:1;color:#8b93a7;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .lang{background:#1a1d27;color:#a9b1c6;border:1px solid rgba(255,255,255,.12);border-radius:6px;font:12px system-ui,sans-serif;padding:1px 2px;max-width:96px;cursor:pointer}
  .hdr button{all:unset;cursor:pointer;color:#8b93a7;width:22px;height:22px;text-align:center;border-radius:6px;font-size:14px}
  .hdr button:hover{background:rgba(255,255,255,.08);color:#fff}
  .body{flex:1;display:flex;flex-direction:column;min-height:0}
  .stitle{padding:10px 14px 0;font-size:15px;font-weight:650;min-height:20px;transition:opacity .3s}
  .stage{position:relative;flex:1;min-height:0}
  .stage svg.dia{position:absolute;inset:0;width:100%;height:100%;transition:opacity .4s ease, transform .4s ease}
  .stage svg.enter{opacity:0;transform:translateX(14px)}
  .stage svg.leave{opacity:0;transform:translateX(-14px)}
  .prog{height:3px;background:rgba(255,255,255,.06);margin:0 14px;border-radius:2px;overflow:hidden}
  .prog i{display:block;height:100%;width:0;background:linear-gradient(90deg,#7aa2f7,#bb9af7);transition:width .25s linear}
  .live{padding:8px 14px 6px;min-height:38px;color:#a9b1c6;font-size:13px}
  .live .fut{opacity:.35}
  .live b{color:#fff;font-weight:600;background:rgba(122,162,247,.22);border-radius:3px;padding:0 2px}
  .strip{position:relative;height:14px;margin:2px 14px 10px;cursor:pointer;border-radius:2px;background:rgba(255,255,255,.08);overflow:hidden}
  .strip span{position:absolute;top:0;bottom:0;border-right:1px solid rgba(17,19,26,.9)}
  .strip span.building{background:repeating-linear-gradient(45deg,rgba(122,162,247,.35) 0 4px,rgba(122,162,247,.1) 4px 8px);background-size:12px 12px;animation:mv 1s linear infinite}
  .strip span.ready{background:rgba(122,162,247,.5)}
  .strip span.error{background:rgba(247,118,142,.6)}
  .strip .head{position:absolute;top:0;width:2px;height:14px;background:#fff;border-radius:1px;transition:left .25s linear;z-index:2}
  .badge{font-size:11px;font-weight:600;color:#7aa2f7;margin-left:8px;animation:blink 1.6s ease-in-out infinite}
  @keyframes blink{50%{opacity:.35}}
  @keyframes mv{to{background-position:12px 0}}
  .cta{margin:auto;text-align:center;padding:20px;color:#a9b1c6}
  .cta button{all:unset;cursor:pointer;margin-top:10px;padding:7px 14px;border-radius:8px;background:#7aa2f7;color:#11131a;font-weight:650}
  /* svg */
  .msg{fill:#8b93a7;font-size:15px}
  .n{opacity:0;transform:translateY(10px) scale(.8);transform-box:fill-box;transform-origin:center;
     transition:opacity .45s ease,transform .5s cubic-bezier(.2,.9,.3,1.35)}
  .n.on{opacity:1;transform:none}
  .disc{fill:color-mix(in srgb,var(--c) 22%,#11131a);stroke:var(--c);stroke-width:2}
  .ring{fill:none;stroke:var(--c);stroke-width:2;opacity:0;transition:opacity .3s}
  .n.act .ring{opacity:.9;animation:pulse 1.3s ease-in-out infinite;transform-box:fill-box;transform-origin:center}
  .n.act .disc{fill:color-mix(in srgb,var(--c) 40%,#11131a)}
  .n.act .lbl{fill:#fff}
  @keyframes pulse{0%,100%{transform:scale(1);opacity:.9}50%{transform:scale(1.12);opacity:.35}}
  .ico{font-family:"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif}
  .lbl{fill:#c9d1e4;font-size:13px;font-weight:550;transition:fill .3s}
  .lbl.big{font-size:14px;font-weight:700}
  .lbl.row{font-size:15px}
  .sub{fill:#e0af68;font-size:11px;font-weight:600}
  .e{opacity:0;transition:opacity .3s}.e.on{opacity:1}
  .e .l{fill:none;stroke:#5d6680;stroke-width:2;stroke-dasharray:1;stroke-dashoffset:1;transition:stroke-dashoffset .7s ease}
  .e.on .l{stroke-dashoffset:0}
  .e .ah{fill:#5d6680;opacity:0;transition:opacity .2s}.e.on .ah{opacity:1}
  .elbl{fill:#8b93a7;font-size:11px;font-style:italic;paint-order:stroke;stroke:#11131a;stroke-width:4px}
  .ghead{font-size:15px;font-weight:700}
  .sep{stroke:rgba(255,255,255,.12);stroke-width:1.5;stroke-dasharray:4 4}
  .vs{fill:#11131a;stroke:rgba(255,255,255,.2)} .vst{fill:#8b93a7;font-size:11px;font-weight:700}
  .axis{stroke:#5d6680;stroke-width:2}.axishead{fill:#5d6680}
  .statv{fill:#e0af68;font-size:62px;font-weight:800}
  .statc{fill:#c9d1e4;font-size:15px}
  .ctitle{fill:#e6e9f2;font-size:17px;font-weight:650}
  .hint{fill:#7aa2f7;font-size:13px;animation:blink 1.6s ease-in-out infinite}
  .spin{fill:none;stroke:#7aa2f7;stroke-width:3;stroke-dasharray:60 270;stroke-linecap:round;transform-box:fill-box;transform-origin:center;animation:rot 1.2s linear infinite}
  @keyframes rot{to{transform:rotate(360deg)}}
  /* free drawings (layout "draw") */
  .fx .rv{opacity:0;transform:translateY(8px) scale(.94);transform-box:fill-box;transform-origin:center;
     transition:opacity .5s ease,transform .6s cubic-bezier(.2,.9,.3,1.3)}
  .fx .rv.on{opacity:1;transform:none}
  .fx .rv.act{filter:var(--fxglow)}
  .fx .fx-draw{stroke-dasharray:1;stroke-dashoffset:1;transition:stroke-dashoffset 1.1s ease}
  .fx .rv.on>.fx-draw,.fx .rv.on>.fxw>.fx-draw{stroke-dashoffset:0}
  .fx .fxw{transform-box:fill-box;transform-origin:center}
  .fx .fx-spin{animation:rot 4s linear infinite}
  .fx .fx-pulse{animation:fxpulse 1.6s ease-in-out infinite}
  .fx .fx-float{animation:fxfloat 2.4s ease-in-out infinite}
  .fx .fx-shake{animation:fxshake .5s ease-in-out infinite}
  .fx .fx-blink{animation:blink 1.4s ease-in-out infinite}
  .fx .fx-flow{stroke-dasharray:7 6;animation:fxflow .8s linear infinite}
  @keyframes fxpulse{50%{transform:scale(1.08)}}
  @keyframes fxfloat{50%{transform:translateY(-6px)}}
  @keyframes fxshake{25%{transform:rotate(-4deg)}75%{transform:rotate(4deg)}}
  @keyframes fxflow{to{stroke-dashoffset:-13}}
  `;

  const DEFAULTS = { chunkSec: 150, lookaheadMin: 10, autoOpen: false, labelLanguage: "English", visualStyle: "mixed" };
  // caption language codes YouTube uses for each label language (live line translation)
  const LANG_CODE = { English: "en", French: "fr", Spanish: "es", German: "de", Italian: "it", Portuguese: "pt", Dutch: "nl",
    Polish: "pl", Turkish: "tr", Russian: "ru", Arabic: "ar", Hindi: "hi", Chinese: "zh-Hans", Japanese: "ja", Korean: "ko" };
  const LANGS = ["English", "French", "Spanish", "German", "Italian", "Portuguese", "Dutch", "Polish", "Turkish", "Russian", "Arabic", "Hindi", "Chinese", "Japanese", "Korean"];
  const S = {
    open: false, videoId: null, info: null, tr: null, iv: [], scenes: [], overview: null, gen: 0, tries: {},
    running: 0, settings: { ...DEFAULTS }, fatal: null, cacheKey: null, phase: "idle", ovShownAt: 0,
  };
  let ui = null, renderer = null;

  const video = () => document.querySelector("#movie_player video.html5-main-video") || document.querySelector("#movie_player video") || document.querySelector("video");
  const curVid = () => (location.pathname === "/watch" ? new URLSearchParams(location.search).get("v") : null);
  const store = {
    get: (k) => new Promise((r) => chrome.storage.local.get(k, (o) => r(o[k]))),
    set: (k, v) => new Promise((r) => chrome.storage.local.set({ [k]: v }, r)),
    del: (k) => new Promise((r) => chrome.storage.local.remove(k, r)),
  };
  const send = (msg) => new Promise((r) => {
    try { chrome.runtime.sendMessage(msg, (res) => r(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : res)); }
    catch (e) { r({ error: String(e) }); }
  });

  // ---------------- UI
  function buildUI() {
    const host = document.createElement("div");
    host.id = "simpleyt-host";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${CSS}</style>
      <div class="panel">
        <div class="hdr"><span class="dot"></span><span class="name">SimpleYT</span><span class="status"></span>
          <select class="lang" title="Language of the visuals"></select>
          <button class="regen" title="Regenerate visuals for this video">↻</button>
          <button class="opts" title="Settings">⚙</button>
          <button class="min" title="Minimise">–</button>
          <button class="close" title="Close (Alt+Shift+V)">×</button></div>
        <div class="body">
          <div class="stitle"></div>
          <div class="stage"></div>
          <div class="prog"><i></i></div>
          <div class="live"></div>
          <div class="strip"><div class="head"></div></div>
        </div>
      </div>`;
    const $ = (s) => root.querySelector(s);
    const panel = $(".panel");
    ui = { host, root, panel, status: $(".status"), dot: $(".dot"), stitle: $(".stitle"), stage: $(".stage"),
      bar: $(".prog i"), live: $(".live"), strip: $(".strip"), head: $(".strip .head") };
    renderer = new Renderer(ui.stage);
    ui.lang = $(".lang");
    ui.lang.innerHTML = LANGS.map((l) => `<option value="${l}">${l}</option>`).join("") + `<option value="auto">Same as video</option>`;
    store.get("lvSettings").then((st) => { ui.lang.value = (st && st.labelLanguage) || DEFAULTS.labelLanguage; });
    ui.lang.onchange = async () => {
      const st = (await store.get("lvSettings")) || {};
      await store.set("lvSettings", { ...st, labelLanguage: ui.lang.value }); // the storage listener restarts the panel
    };

    $(".close").onclick = () => setOpen(false);
    $(".min").onclick = () => { panel.classList.toggle("min"); savePos(); };
    $(".opts").onclick = () => send({ type: "openOptions" });
    $(".regen").onclick = async () => { if (S.cacheKey) await store.del(S.cacheKey); S.videoId = null; tickNav(true); };
    ui.strip.onclick = (e) => {
      const v = video(); const r = ui.strip.getBoundingClientRect();
      if (v && S.tr) v.currentTime = ((e.clientX - r.left) / r.width) * S.tr.duration;
    };
    // drag
    $(".hdr").addEventListener("mousedown", (e) => {
      if (e.target.closest("button, select")) return;
      const r = panel.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
      const mv = (ev) => {
        panel.style.left = Math.max(0, Math.min(innerWidth - 80, ev.clientX - ox)) + "px";
        panel.style.top = Math.max(0, Math.min(innerHeight - 40, ev.clientY - oy)) + "px";
        panel.style.right = "auto";
      };
      const up = () => { removeEventListener("mousemove", mv); removeEventListener("mouseup", up); savePos(); };
      addEventListener("mousemove", mv); addEventListener("mouseup", up);
      e.preventDefault();
    });
    new ResizeObserver(() => savePos()).observe(panel);
    store.get("lvPos").then((p) => {
      if (!p) return;
      Object.assign(panel.style, { left: p.left, top: p.top, right: p.left ? "auto" : "", width: p.width, height: p.height });
      if (p.min) panel.classList.add("min");
    });
    document.addEventListener("fullscreenchange", placeHost);
    placeHost();
  }
  let posTimer;
  function savePos() {
    clearTimeout(posTimer);
    posTimer = setTimeout(() => {
      const st = ui.panel.style;
      store.set("lvPos", { left: st.left, top: st.top, width: st.width, height: st.height, min: ui.panel.classList.contains("min") });
    }, 300);
  }
  function placeHost() {
    if (!ui) return;
    const parent = document.fullscreenElement || document.body;
    if (ui.host.parentNode !== parent) parent.appendChild(ui.host);
  }
  function setStatus(text, ok = false) {
    if (!ui) return;
    ui.status.textContent = text;
    ui.dot.classList.toggle("ok", ok);
  }
  function showCta(text, btnText, fn) {
    renderer.key = null;
    ui.stage.innerHTML = `<div class="cta"><div></div>${btnText ? "<button></button>" : ""}</div>`;
    ui.stage.querySelector(".cta div").textContent = text;
    if (btnText) { const b = ui.stage.querySelector("button"); b.textContent = btnText; b.onclick = fn; }
  }
  function clearStage() { if (ui.stage.querySelector(".cta")) ui.stage.innerHTML = ""; }

  async function setOpen(open) {
    S.open = open;
    await store.set("lvOpen", open);
    if (open) {
      if (!ui) buildUI();
      ui.host.style.display = "";
      tickNav(true);
    } else if (ui) ui.host.style.display = "none";
  }

  // ---------------- pipeline
  // Coverage is a list of time intervals [a,b) (ready / building / error). Slices are planned from the
  // playhead: small first (30 s, so the first visuals arrive fast), growing to chunkSec further ahead.
  const CACHE_V = 3; // v3: drops visuals cached by older versions (some were in the wrong language)
  const num = (x, d) => (Number.isFinite(+x) ? +x : d);
  const esc = (s) => String(s).replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]);
  const labelName = () => (S.settings.labelLanguage !== "auto" ? S.settings.labelLanguage : S.tr?.spokenName || "English");

  async function start(videoId) {
    const gen = ++S.gen;
    Object.assign(S, { videoId, info: null, tr: null, disp: null, iv: [], scenes: [], overview: null, fatal: null, cacheKey: null, tries: {}, phase: "transcript", lastErr: null, daily: false });
    S.settings = { ...DEFAULTS, ...((await store.get("lvSettings")) || {}) };
    ui.stitle.textContent = "";
    ui.live.textContent = "";
    ui.bar.style.width = "0";
    drawStrip();

    const key = await send({ type: "hasKey" });
    if (gen !== S.gen) return;
    if (!key || !key.ok) {
      setStatus("no API key");
      showCta("Add an API key (Gemini, Claude or an OpenAI-compatible endpoint) to generate the visuals.", "Open settings", () => send({ type: "openOptions" }));
      S.fatal = "nokey";
      return;
    }
    clearStage();
    renderer.card("🎬", "Loading…", "finding the player");
    setStatus("reading transcript");

    let info = null;
    for (let i = 0; i < 60 && gen === S.gen; i++) {
      const r = await bridge("playerInfo");
      if (r.info && r.info.videoId === videoId && !r.info.stale) { info = r.info; break; }
      await new Promise((res) => setTimeout(res, 250));
    }
    if (gen !== S.gen) return;
    if (!info) { setStatus("player not found"); renderer.message("Could not reach the YouTube player."); return; }
    S.info = info;
    renderer.card("🎬", info.title, "getting the transcript");

    const tr = await getTranscript(info, (step) => { if (gen === S.gen) { setStatus(step); renderer.card("🎬", info.title, step); } });
    if (gen !== S.gen) return;
    if (!tr) {
      setStatus("no transcript");
      renderer.message("This video has no captions or transcript, so there is nothing to visualise.");
      S.fatal = "notr";
      return;
    }
    const last = tr.segments[tr.segments.length - 1];
    tr.duration = Math.max(info.duration || 0, last.t + last.d);
    S.tr = tr;
    ui.status.title = `transcript: ${tr.lang || "?"} via ${tr.source}${tr.mismatch ? " (language mismatch, labels forced to " + labelName() + ")" : ""}`;

    const style = S.settings.visualStyle || "mixed";
    S.cacheKey = `lv${CACHE_V}:${videoId}:${tr.spokenLang || tr.lang}:${S.settings.labelLanguage}${style === "classic" ? "" : ":" + style}`;
    let cache = (await store.get(S.cacheKey)) || {};
    if (gen !== S.gen) return;
    // never show saved visuals that are in another language than the one selected
    const lname = labelName();
    if (wrongScript(sceneStrings(cache.scenes || []), lname)) cache = { ov: cache.ov };
    if (cache.ov && wrongScript(cache.ov.nodes.map((n) => n.label).concat(cache.ov.title), lname)) cache.ov = null;
    S.scenes = cache.scenes || [];
    S.iv = (cache.iv || []).map(([a, b]) => ({ a, b, state: "ready", tries: 1 }));
    S.overview = cache.ov || null;
    S.phase = "visuals";
    loadDisplay(gen);
    renderer.card("🎬", info.title, "preparing visuals");
    drawStrip();
    if (!S.overview) requestOverview(gen);
    pump();
  }

  // ---- live line at the bottom: in the chosen language when the transcript is in another one
  async function loadDisplay(gen) {
    const code = LANG_CODE[S.settings.labelLanguage];
    if (!code) return; // "Same as video": original captions
    const d = await getDisplayTranscript(S.info, S.tr, code).catch(() => null);
    if (gen !== S.gen) return;
    S.disp = d;
  }

  // ---- language check of visuals (same rules as background.js)
  const SCRIPT_RE = {
    arab: /[\u0600-\u06FF]/g, cyr: /[\u0400-\u04FF]/g, cjk: /[\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/g,
    hebr: /[\u0590-\u05FF]/g, deva: /[\u0900-\u097F]/g, greek: /[\u0370-\u03FF]/g, thai: /[\u0E00-\u0E7F]/g,
    latin: /[A-Za-z\u00C0-\u024F]/g,
  };
  const NAME_SCRIPT = {
    english: "latin", french: "latin", spanish: "latin", german: "latin", italian: "latin", portuguese: "latin", dutch: "latin",
    polish: "latin", turkish: "latin", russian: "cyr", arabic: "arab", hindi: "deva", chinese: "cjk", japanese: "cjk", korean: "cjk",
  };
  function scriptOf(t) {
    let best = null, n = 0;
    for (const [k, re] of Object.entries(SCRIPT_RE)) { const m = (t.match(re) || []).length; if (m > n) { n = m; best = k; } }
    return best;
  }
  // texts written inside a free drawing
  const svgTexts = (svg) => [...String(svg || "").matchAll(/>([^<>]+)</g)].map((m) => m[1].replace(/&[a-z#0-9]+;/gi, " ").trim()).filter(Boolean);
  const sceneStrings = (scenes) => scenes.flatMap((s) => [s.title, ...(s.nodes || []).map((n) => n.label), ...(s.groups || []), s.stat?.caption, ...svgTexts(s.svg)]);
  function wrongScript(strings, lname) {
    const want = NAME_SCRIPT[String(lname).toLowerCase().split(/[\s(]/)[0]];
    return !!want && strings.filter(Boolean).some((s) => { const sc = scriptOf(String(s)); return sc && sc !== want; });
  }

  // ---- start-up overview: one fast call that gives the video's main topics
  async function requestOverview(gen) {
    const segs = S.tr.segments;
    const head = segs.filter((s) => s.t < 90);
    const rest = segs.filter((s) => s.t >= 90);
    const step = Math.max(1, Math.ceil(rest.length / 60));
    const sample = [...head, ...rest.filter((_, i) => i % step === 0)]
      .map((s) => `[${Math.round(s.t)}] ${s.text}`).join("\n").slice(0, 6000);
    const res = await send({
      type: "overview",
      payload: { title: S.info.title, author: S.info.author, sample, labelName: labelName(), duration: S.tr.duration },
    });
    if (gen !== S.gen) return;
    if (!res || !res.overview) {
      noteError(res);
      if (res && res.fatal) return;
      const wait = res && res.rateLimited ? res.retryAfter * 1000 : 8000;
      if (!(res && res.daily)) setTimeout(() => gen === S.gen && !S.overview && requestOverview(gen), wait);
      return;
    }
    const o = res.overview, c = o.center || {};
    const nodes = [{ id: "c", label: String(c.label || S.info.title).slice(0, 30), icon: String(c.icon || "🎬").slice(0, 8), at: 0, kw: [] }];
    (Array.isArray(o.nodes) ? o.nodes : []).slice(0, 6).forEach((n, i) =>
      nodes.push({
        id: "o" + i, label: String(n.label || "").slice(0, 30), icon: String(n.icon || "•").slice(0, 8), at: 0.6 + i * 0.5,
        kw: (Array.isArray(n.kw) ? n.kw : []).map((k) => String(k).toLowerCase().trim()).filter((k) => k.length > 2).slice(0, 3),
      }));
    S.overview = { key: "overview", title: String(o.title || "In this video").slice(0, 60), layout: "hub", nodes: nodes.filter((n) => n.label), edges: [], start: 0, end: 0 };
    saveCache();
  }

  // ---- planning
  function segIndex(t) {
    const a = S.tr.segments;
    let lo = 0, hi = a.length - 1, ans = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (a[m].t <= t) { ans = m; lo = m + 1; } else hi = m - 1; }
    return ans;
  }
  function snapUp(x) {
    const a = S.tr.segments;
    let lo = 0, hi = a.length - 1, ans = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (a[m].t >= x) { ans = m; hi = m - 1; } else lo = m + 1; }
    return ans < 0 ? S.tr.duration : a[ans].t;
  }
  const sliceSize = (a, t) => Math.min(S.settings.chunkSec, Math.max(30, 30 + (a - t)));

  function planNext(t) {
    const dur = S.tr.duration, horizon = t + S.settings.lookaheadMin * 60, now = Date.now();
    S.iv = S.iv.filter((v) => !(v.state === "error" && v.tries < 3 && now >= v.retryAt)); // retry these
    const i0 = segIndex(t);
    let p = i0 >= 0 ? S.tr.segments[i0].t : 0;
    for (let guard = 0; guard < 1000; guard++) {
      if (p >= dur - 0.5 || p > horizon) return null;
      const v = S.iv.find((x) => x.a <= p + 1e-6 && p < x.b - 1e-6);
      if (!v) break;
      p = v.b;
    }
    const nextStart = Math.min(dur, ...S.iv.filter((x) => x.a > p + 1e-6).map((x) => x.a));
    let b = Math.min(nextStart, snapUp(p + sliceSize(p, t)));
    if (nextStart - b < 15) b = nextStart;
    return b - p >= 0.5 ? { a: p, b } : null;
  }

  function noteError(res) {
    if (!res || !res.error) return;
    S.lastErr = res.error;
    if (res.rateLimited) S.pauseUntil = Date.now() + (res.daily ? 600 : res.retryAfter) * 1000;
    if (res.daily) S.daily = true;
  }

  function pump() {
    if (!S.tr || S.fatal || S.phase !== "visuals") return;
    if (Date.now() < (S.pauseUntil || 0)) return;
    const v = video();
    const t = v ? v.currentTime : 0;
    while (S.running < 2) {
      const job = planNext(t);
      if (!job) break;
      buildSlice(job, S.gen);
    }
  }

  async function buildSlice({ a, b }, gen) {
    const k = a.toFixed(1);
    S.tries[k] = (S.tries[k] || 0) + 1;
    const iv = { a, b, state: "building", tries: S.tries[k] };
    S.iv.push(iv);
    S.iv.sort((x, y) => x.a - y.a);
    drawStrip();
    const segs = S.tr.segments.filter((s) => s.t >= a - 0.01 && s.t < b - 0.01);
    if (!segs.length) { iv.state = "ready"; saveCache(); drawStrip(); return; }

    S.running++;
    const prev = [...S.scenes].reverse().find((s) => s.end <= a + 1);
    const res = await send({
      type: "storyboard",
      payload: {
        title: S.info.title, author: S.info.author, start: a, end: b,
        lines: segs.map((s) => `[${s.t.toFixed(1)}] ${s.text}`).join("\n"),
        context: S.tr.segments.filter((s) => s.t < a && s.t >= a - 25).map((s) => s.text).join(" "),
        labelName: labelName(), prevTitle: prev ? prev.title : "",
      },
    });
    S.running--;
    if (gen !== S.gen) return;
    const sc = res && res.scenes ? cleanScenes(res.scenes, a, b) : [];
    if (sc.length) {
      S.scenes = S.scenes.filter((s) => s.end <= a + 0.01 || s.start >= b - 0.01).concat(sc).sort((x, y) => x.start - y.start);
      iv.state = "ready";
      saveCache();
    } else if (res && res.fatal) {
      S.fatal = res.error;
      iv.state = "error"; iv.tries = 9;
      setStatus(res.error);
      showCta(res.error, "Open settings", () => send({ type: "openOptions" }));
    } else if (res && res.rateLimited) {
      noteError(res);
      S.tries[k]--; // a rate limit is not the model failing on this part
      iv.tries--;
      iv.state = "error";
      iv.retryAt = S.pauseUntil;
    } else {
      noteError(res || { error: "no answer from the extension's background" });
      if (res && res.scenes) S.lastErr = "the model answered with no usable scenes";
      iv.state = "error";
      iv.retryAt = Date.now() + 3000 * iv.tries;
    }
    drawStrip();
    pump();
  }

  function cleanScenes(raw, A, B) {
    if (!Array.isArray(raw)) return [];
    const scenes = raw
      .map((s, si) => {
        const start = Math.max(A, Math.min(B, num(s.start, A)));
        const layout = LAYOUTS.includes(s.layout) ? s.layout : "flow";
        const ids = new Set();
        const nodes = (Array.isArray(s.nodes) ? s.nodes : []).slice(0, 6).map((n, i) => {
          let id = String(n.id ?? i);
          while (ids.has(id)) id += "_";
          ids.add(id);
          return {
            id, label: String(n.label || "").slice(0, 40), icon: String(n.icon || "•").slice(0, 8),
            at: num(n.at, NaN), sub: n.sub ? String(n.sub).slice(0, 18) : "",
            group: n.group === 1 || n.group === "1" ? 1 : n.group === 0 || n.group === "0" ? 0 : undefined,
            kw: (Array.isArray(n.kw) ? n.kw : []).map((k) => String(k).toLowerCase().trim()).filter((k) => k.length > 2).slice(0, 4),
          };
        }).filter((n) => n.label);
        const edges = (Array.isArray(s.edges) ? s.edges : [])
          .map((e) => ({ from: String(e.from), to: String(e.to), label: e.label ? String(e.label).slice(0, 24) : "", at: Number.isFinite(+e.at) ? +e.at : undefined }))
          .filter((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to);
        const stat = s.stat && s.stat.value ? { value: String(s.stat.value).slice(0, 10), caption: String(s.stat.caption || ""), at: num(s.stat.at, start) } : null;
        // free drawing: kept as written, sanitised by the renderer when shown
        const svg = layout === "draw" && typeof s.svg === "string" && s.svg.trim() && s.svg.length <= 20000 ? s.svg : "";
        const lay = layout === "stat" && !stat ? "flow" : layout === "draw" && !svg ? "flow" : layout;
        return {
          key: `${A.toFixed(1)}:${si}`, start, end: B, title: String(s.title || "").slice(0, 70),
          layout: lay, nodes: lay === "draw" ? [] : nodes, edges: lay === "draw" ? [] : edges,
          groups: Array.isArray(s.groups) ? s.groups.map(String) : null, stat, ...(svg && lay === "draw" ? { svg } : {}),
        };
      })
      .filter((s) => s.nodes.length || s.stat || s.svg)
      .sort((x, y) => x.start - y.start);
    scenes.forEach((s, i) => {
      s.end = scenes[i + 1] ? scenes[i + 1].start : B;
      if (i === 0) s.start = A;
      s.nodes.forEach((n, k) => { if (!(n.at >= s.start && n.at < s.end)) n.at = s.start + 0.6 * k; });
    });
    return scenes.filter((s) => s.end - s.start > 0.5);
  }

  let cacheTimer;
  function saveCache() {
    clearTimeout(cacheTimer);
    const key = S.cacheKey, iv = S.iv, scenes = S.scenes, ov = S.overview;
    cacheTimer = setTimeout(() => {
      if (!key) return;
      store.set(key, { iv: iv.filter((v) => v.state === "ready").map((v) => [v.a, v.b]), scenes, ov });
    }, 400);
  }

  function drawStrip() {
    if (!ui) return;
    ui.strip.querySelectorAll("span").forEach((s) => s.remove());
    const dur = S.tr ? S.tr.duration : 0;
    if (!dur) return;
    for (const v of S.iv) {
      const sp = document.createElement("span");
      sp.className = v.state === "error" && v.tries < 3 ? "building" : v.state;
      sp.style.left = `${(100 * v.a) / dur}%`;
      sp.style.width = `${(100 * (v.b - v.a)) / dur}%`;
      ui.strip.insertBefore(sp, ui.head);
    }
  }

  function updateStatus(hasScene) {
    if (!S.tr || S.fatal) return;
    const ready = S.iv.filter((v) => v.state === "ready").reduce((s, v) => s + v.b - v.a, 0);
    const pct = Math.min(100, Math.round((100 * ready) / S.tr.duration));
    const lang = (S.tr.spokenLang || S.tr.lang || "").toUpperCase();
    const wait = Math.ceil(((S.pauseUntil || 0) - Date.now()) / 1000);
    const extra = S.daily ? " · API quota used up" : wait > 0 ? ` · rate limited, retry in ${wait}s` : S.running ? " · building…" : "";
    setStatus(`${lang ? lang + " · " : ""}${pct}% ready${extra}`, hasScene);
    ui.status.title = `transcript: ${S.tr.lang || "?"} via ${S.tr.source}${S.disp ? `\nbottom text: ${S.disp.lang} via ${S.disp.source}` : ""}${S.lastErr ? `\nlast API error: ${S.lastErr}` : ""}`;
  }

  function findScene(t) {
    let lo = 0, hi = S.scenes.length - 1, ans = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (S.scenes[m].start <= t) { ans = m; lo = m + 1; } else hi = m - 1; }
    const s = S.scenes[ans];
    return s && t < s.end + 1 ? s : null;
  }

  // last item of a time-sorted array with .t <= t (-1 if none)
  function lastAt(arr, t) {
    let lo = 0, hi = arr.length - 1, ans = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (arr[m].t <= t) { ans = m; lo = m + 1; } else hi = m - 1; }
    return ans;
  }
  // shows the line at the bottom (in the chosen language when available) and returns the words
  // spoken around t in the original transcript, which drive the highlighting
  function renderLive(t) {
    let near = "";
    const i = segIndex(t);
    const seg = i >= 0 ? S.tr.segments[i] : null;
    if (seg && t <= seg.t + seg.d + 2) {
      near = seg.text.toLowerCase();
      const words = S.tr.words;
      if (words.length) {
        let k = lastAt(words, t); const parts = [];
        while (k >= 0 && words[k].t > t - 3) parts.unshift(words[k--].w);
        near = parts.join(" ").toLowerCase();
      }
    }
    showLine(S.disp || S.tr, t);
    return near;
  }
  function showLine(tr, t) {
    const i = lastAt(tr.segments, t);
    const seg = i >= 0 ? tr.segments[i] : null;
    if (!seg || t > seg.t + seg.d + 2) { ui.live.textContent = ""; return; }
    const words = tr.words;
    if (words.length) {
      const w = lastAt(words, t);
      const from = Math.max(0, w - 12);
      ui.live.innerHTML = words.slice(from, w + 3).map((x, k) =>
        from + k === w ? `<b>${esc(x.w)}</b>` : from + k > w ? `<span class="fut">${esc(x.w)}</span>` : esc(x.w)).join(" ");
    } else ui.live.textContent = seg.text;
  }

  // ---------------- loop
  let lastPump = 0;
  function loop() {
    if (!S.open || !ui || !S.tr || S.phase !== "visuals") return;
    const v = video();
    if (!v) return;
    const t = v.currentTime;
    ui.head.style.left = `${(100 * t) / S.tr.duration}%`;
    const live = renderLive(t);
    const sc = findScene(t);
    if (sc) {
      clearStage();
      if (renderer.key !== sc.key) ui.stitle.textContent = sc.title;
      renderer.show(sc);
      renderer.tick(t, live);
      ui.bar.style.width = `${Math.min(100, (100 * (t - sc.start)) / Math.max(1, sc.end - sc.start))}%`;
    } else if (!S.fatal) {
      ui.bar.style.width = "0";
      const iv = S.iv.find((x) => x.a <= t && t < x.b);
      if (S.daily || (iv && iv.state === "error" && iv.tries >= 3)) {
        ui.stitle.textContent = "";
        renderer.message(S.daily ? `Your API quota is used up for now. ${S.lastErr || ""}` : `The model failed on this part: ${S.lastErr || "unknown error"}. Press ↻ to retry.`);
      } else if (S.overview) {
        // start-up phase: the video's main topics, revealed one by one while this part is prepared
        if (renderer.key !== "overview") {
          S.ovShownAt = performance.now();
          ui.stitle.innerHTML = `${esc(S.overview.title)}<span class="badge">preparing this part…</span>`;
        }
        renderer.show(S.overview);
        renderer.tick((performance.now() - S.ovShownAt) / 1000, live);
      } else {
        ui.stitle.textContent = "";
        const wait = Math.ceil(((S.pauseUntil || 0) - Date.now()) / 1000);
        renderer.card("🎬", S.info.title, wait > 0 ? `API rate limit, retrying in ${wait}s` : S.lastErr ? `retrying… (${S.lastErr.slice(0, 40)})` : "preparing visuals…");
      }
    }
    if (Date.now() - lastPump > 1000) { lastPump = Date.now(); pump(); updateStatus(!!sc); }
  }
  setInterval(loop, 200);

  // ---------------- navigation
  function tickNav(force) {
    if (!S.open) return;
    const v = curVid();
    if (!v) { if (ui) { setStatus("open a video"); S.tr = null; S.videoId = null; renderer.message("Open a YouTube video to see live visuals."); } return; }
    if (force || v !== S.videoId) start(v);
  }
  document.addEventListener("yt-navigate-finish", () => tickNav());
  setInterval(() => tickNav(), 1000);

  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== "local" || !ch.lvSettings) return;
    const a = ch.lvSettings.oldValue || {}, b = ch.lvSettings.newValue || {};
    if (ui && ui.lang && b.labelLanguage) ui.lang.value = b.labelLanguage;
    if (S.open && JSON.stringify(a) !== JSON.stringify(b)) { S.videoId = null; tickNav(true); }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "toggle") setOpen(!S.open);
  });

  store.get("lvSettings").then(async (st) => {
    const open = await store.get("lvOpen");
    if ((st && st.autoOpen) || open) setOpen(true);
  });
})();
