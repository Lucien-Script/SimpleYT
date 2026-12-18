// Transcript acquisition (isolated world). Tries, in order:
//   1. captions the player already downloaded (sniffed by page-bridge.js)
//   2. a direct fetch of the caption track (json3)
//   3. switching captions on through the player API and sniffing that download
//   4. scraping YouTube's "Show transcript" panel
(() => {
  let reqSeq = 0;
  const pending = new Map();
  const listeners = new Set();

  window.addEventListener("message", (e) => {
    const d = e.data;
    if (e.source !== window || !d || d.source !== "lv-bridge") return;
    if (d.type === "reply" && pending.has(d.reqId)) {
      pending.get(d.reqId)(d);
      pending.delete(d.reqId);
    } else if (d.type === "captions") listeners.forEach((fn) => fn(d));
  });

  function bridge(type, payload = {}, timeout = 10000) {
    return new Promise((resolve) => {
      const reqId = ++reqSeq;
      pending.set(reqId, resolve);
      window.postMessage({ source: "lv-content", type, reqId, ...payload }, "*");
      setTimeout(() => { if (pending.has(reqId)) { pending.delete(reqId); resolve({ timeout: true }); } }, timeout);
    });
  }

  const decode = (s) => { const t = document.createElement("textarea"); t.innerHTML = s; return t.value; };
  const clean = (s) => decode(String(s || "")).replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").replace(/\s+/g, " ").replace(/\[(music|musique|applause|applaudissements)\]/gi, "").trim();

  // -> { segments:[{t,d,text}], words:[{t,w}] }
  function parseCaptions(body) {
    if (!body) return null;
    body = body.trim();
    const segments = [], words = [];
    if (body.startsWith("{")) {
      let j;
      try { j = JSON.parse(body); } catch { return null; }
      for (const ev of j.events || []) {
        if (!ev.segs) continue;
        const t = (ev.tStartMs || 0) / 1000;
        const text = clean(ev.segs.map((s) => s.utf8).join(""));
        if (!text) continue;
        segments.push({ t, d: (ev.dDurationMs || 0) / 1000, text });
        for (const s of ev.segs) {
          const w = clean(s.utf8);
          if (w) words.push({ t: t + (s.tOffsetMs || 0) / 1000, w });
        }
      }
    } else if (body.startsWith("<")) {
      const doc = new DOMParser().parseFromString(body, "text/xml");
      doc.querySelectorAll("text").forEach((n) =>
        segments.push({ t: +n.getAttribute("start"), d: +n.getAttribute("dur") || 0, text: clean(n.textContent) })
      );
      doc.querySelectorAll("p").forEach((n) =>
        segments.push({ t: +n.getAttribute("t") / 1000, d: +n.getAttribute("d") / 1000 || 0, text: clean(n.textContent) })
      );
    }
    const segs = segments.filter((s) => s.text).sort((a, b) => a.t - b.t);
    if (!segs.length) return null;
    for (let i = 0; i < segs.length; i++) {
      const nx = segs[i + 1];
      if (!segs[i].d && nx) segs[i].d = nx.t - segs[i].t;
      if (nx && segs[i].t + segs[i].d > nx.t) segs[i].d = Math.max(0.3, nx.t - segs[i].t); // rolling ASR overlap
    }
    // word timings are only meaningful when segments are word-split (ASR)
    return { segments: segs, words: words.length > segs.length * 1.5 ? words : [] };
  }

  // Pick the caption track in the language actually spoken:
  // 1. auto-generated (ASR) track = spoken language   2. the player's default track for the audio
  // 3. a human track in the ASR language   4. English   5. first track
  function pickTrack(tracks, defaultIdx) {
    if (!tracks || !tracks.length) return null;
    const base = (l) => (l || "").split("-")[0].toLowerCase();
    const asr = tracks.find((t) => t.kind === "asr");
    const human = tracks.filter((t) => t.kind !== "asr");
    if (asr) return human.find((t) => base(t.languageCode) === base(asr.languageCode)) || asr;
    const def = tracks[defaultIdx];
    if (def) return def;
    return human.find((t) => base(t.languageCode) === "en") || tracks[0];
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitFor(fn, ms) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await sleep(200); }
    return null;
  }
  const tsToSec = (s) => s.split(":").reduce((a, b) => a * 60 + +b, 0);

  // ---- language sanity check: the text's writing system must fit the track language
  const SCRIPTS = {
    arab: /[\u0600-\u06FF]/g, cyr: /[\u0400-\u04FF]/g, cjk: /[\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/g,
    hebr: /[\u0590-\u05FF]/g, deva: /[\u0900-\u097F]/g, greek: /[\u0370-\u03FF]/g, thai: /[\u0E00-\u0E7F]/g,
    latin: /[A-Za-z\u00C0-\u024F]/g,
  };
  const LANG_SCRIPT = {
    ar: "arab", fa: "arab", ur: "arab", ru: "cyr", uk: "cyr", bg: "cyr", be: "cyr", kk: "cyr", mk: "cyr",
    zh: "cjk", ja: "cjk", ko: "cjk", he: "hebr", iw: "hebr", hi: "deva", mr: "deva", ne: "deva", el: "greek", th: "thai",
  };
  const LATIN = "en fr de es it pt nl pl tr vi id ms sv da no nb fi cs sk ro hu hr sl et lv lt ca eu gl ga cy is af sw tl fil sq az uz".split(" ");
  function scriptOf(text) {
    let best = null, n = 0;
    for (const [k, re] of Object.entries(SCRIPTS)) {
      const c = (text.match(re) || []).length;
      if (c > n) { n = c; best = k; }
    }
    return best;
  }
  function fitsLang(parsed, lang) {
    if (!parsed || !lang) return !!parsed;
    const base = lang.split("-")[0].toLowerCase();
    const expected = LANG_SCRIPT[base] || (LATIN.includes(base) ? "latin" : null);
    if (!expected) return true;
    const sample = parsed.segments.slice(0, 80).map((s) => s.text).join(" ");
    return scriptOf(sample) === expected;
  }

  // ---- "Show transcript" panel
  const SEG_SEL = "ytd-transcript-segment-renderer, transcript-segment-view-model";
  function readSegments() {
    const segs = [];
    document.querySelectorAll(SEG_SEL).forEach((n) => {
      const parts = (n.innerText || "").split("\n").map((s) => s.trim()).filter(Boolean);
      const ts = parts.find((p) => /^\d{1,2}(:\d{2}){1,2}$/.test(p));
      if (!ts) return;
      const text = clean(parts.filter((p) => p !== ts).join(" "));
      if (text) segs.push({ t: tsToSec(ts), d: 0, text });
    });
    return segs;
  }
  // pick the wanted language in the panel's language menu (best effort, YouTube markup changes often)
  async function choosePanelLanguage(track, langName) {
    const footer = document.querySelector("ytd-transcript-footer-renderer");
    if (!footer || !track) return false;
    const trigger = footer.querySelector("tp-yt-paper-button, button, #label, yt-dropdown-menu");
    if (!trigger) return false;
    const current = (footer.innerText || "").trim();
    if (current.startsWith(track.name)) return true;
    trigger.click();
    const items = await waitFor(() => {
      const xs = [...document.querySelectorAll("tp-yt-paper-listbox a, tp-yt-paper-listbox tp-yt-paper-item, yt-dropdown-menu a, ytd-menu-service-item-renderer")]
        .filter((x) => x.offsetParent !== null);
      return xs.length ? xs : null;
    }, 2000);
    if (!items) return false;
    const txt = (x) => (x.innerText || "").trim();
    const hit = items.find((x) => txt(x) === track.name) || items.find((x) => langName && txt(x).startsWith(langName));
    if (!hit) { document.body.click(); return false; }
    hit.click();
    await sleep(1200);
    return true;
  }
  async function scrapePanel(track, langName) {
    const before = readSegments().slice(0, 3).map((s) => s.text).join("|");
    const btn =
      document.querySelector("ytd-video-description-transcript-section-renderer button") ||
      [...document.querySelectorAll("button")].find((b) => /transcri/i.test(b.getAttribute("aria-label") || b.textContent || ""));
    if (!btn) return null;
    btn.click();
    // wait for this video's segments (the panel can still hold the previous video's for a moment)
    const t0 = Date.now();
    await waitFor(() => {
      const now = readSegments().slice(0, 3).map((s) => s.text).join("|");
      return now && (now !== before || Date.now() - t0 > 2500);
    }, 8000);
    await choosePanelLanguage(track, langName).catch(() => false);
    await sleep(300);
    const segs = readSegments();
    const panel = document.querySelector('ytd-engagement-panel-section-list-renderer[target-id*="transcript"]');
    if (panel) panel.setAttribute("visibility", "ENGAGEMENT_PANEL_VISIBILITY_HIDDEN");
    if (!segs.length) return null;
    segs.sort((a, b) => a.t - b.t).forEach((s, i, a) => (s.d = a[i + 1] ? a[i + 1].t - s.t : 5));
    return { segments: segs, words: [] };
  }

  const langName = (code) => {
    try { return new Intl.DisplayNames(["en"], { type: "language" }).of(code); } catch { return code; }
  };

  // -> { segments, words, lang, spokenLang, spokenName, source, mismatch }
  async function getTranscript(info, onStep = () => {}) {
    const track = pickTrack(info.tracks, info.defaultIdx);
    const asr = (info.tracks || []).find((t) => t.kind === "asr");
    const lang = track ? track.languageCode : "";
    const spokenLang = (asr && asr.languageCode) || lang;
    const spokenName = spokenLang ? langName(spokenLang.split("-")[0]) : "";
    const meta = { lang, spokenLang, spokenName };
    let wrongLang = null;
    const accept = (parsed, source) => {
      if (!parsed) return null;
      if (fitsLang(parsed, lang)) return { ...parsed, ...meta, source };
      wrongLang = wrongLang || { ...parsed, ...meta, source, mismatch: true };
      return null;
    };

    let r = await bridge("captured", { videoId: info.videoId, lang });
    let got = accept(parseCaptions(r.body), "player");
    if (got) return got;

    if (track) {
      onStep("fetching captions");
      r = await bridge("fetchTrack", { baseUrl: track.baseUrl });
      if ((got = accept(parseCaptions(r.body), "track"))) return got;

      onStep("asking the player for captions");
      r = await bridge("forceCaptions", { languageCode: lang, videoId: info.videoId }, 6000);
      if ((got = accept(parseCaptions(r.body), "player-forced"))) return got;
    }

    onStep("reading the transcript panel");
    if ((got = accept(await scrapePanel(track, spokenName), "panel"))) return got;
    // last resort: a transcript in another language still carries the content; labels stay in the spoken language
    return wrongLang;
  }

  // Text for the live line at the bottom, in the language the user picked (target = code such as "en").
  // 1. a real caption track in that language   2. YouTube's machine translation of the transcript track.
  // -> { segments, words, lang, source } or null when the transcript is already in that language / nothing found
  async function getDisplayTranscript(info, tr, target) {
    const base = (l) => (l || "").split("-")[0].toLowerCase();
    if (!target || !tr || base(tr.lang) === base(target)) return null;
    const tracks = info.tracks || [];
    const own = tracks.filter((t) => base(t.languageCode) === base(target)).sort((a, b) => (a.kind === "asr") - (b.kind === "asr"))[0];
    if (own) {
      let r = await bridge("captured", { videoId: info.videoId, lang: own.languageCode });
      let p = parseCaptions(r.body);
      if (!fitsLang(p, target)) { r = await bridge("fetchTrack", { baseUrl: own.baseUrl }); p = parseCaptions(r.body); }
      if (!fitsLang(p, target)) { r = await bridge("forceCaptions", { languageCode: own.languageCode, videoId: info.videoId }, 6000); p = parseCaptions(r.body); }
      if (fitsLang(p, target)) return { ...p, lang: own.languageCode, source: own.kind === "asr" ? "auto captions" : "captions" };
    }
    const src = tracks.find((t) => t.languageCode === tr.lang && (t.kind === "asr") === !!tr.words.length) || tracks.find((t) => t.languageCode === tr.lang);
    const r = await bridge("fetchTranslated", { videoId: info.videoId, lang: tr.lang, tlang: target, baseUrl: src ? src.baseUrl : "" }, 9000);
    const p = parseCaptions(r.body);
    if (fitsLang(p, target)) return { ...p, lang: target, source: "YouTube translation" };
    return null;
  }

  window.LV = window.LV || {};
  Object.assign(window.LV, { bridge, getTranscript, getDisplayTranscript, parseCaptions });
})();
