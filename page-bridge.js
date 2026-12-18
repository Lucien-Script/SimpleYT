// Runs in the page's MAIN world (document_start).
// 1) Sniffs the caption files YouTube's own player downloads (/api/timedtext),
//    which carry the proof-of-origin token that plain fetches lack.
// 2) Answers the content script's questions about the player.
(() => {
  if (window.__lvBridge) return;
  window.__lvBridge = true;

  const SRC_OUT = "lv-bridge";
  const SRC_IN = "lv-content";
  const captured = {}; // key `${videoId}|${lang}|${tlang}` -> raw body
  const capturedUrls = {}; // key `${videoId}|${lang}` -> URL the player used (it carries the player's token)

  function vidFromUrl(u) {
    try { return new URL(u, location.href).searchParams.get("v"); } catch { return null; }
  }
  function langsFromUrl(u) {
    try {
      const p = new URL(u, location.href).searchParams;
      return { lang: p.get("lang") || "", tlang: p.get("tlang") || "" };
    } catch { return { lang: "", tlang: "" }; }
  }
  const base = (l) => (l || "").split("-")[0].toLowerCase();
  // a capture matches only if it is the wanted language and the wanted translation (none by default)
  function findCaptured(videoId, lang, tlang = "") {
    const hit = Object.entries(captured).find(([k]) => {
      const [v, l, tl] = k.split("|");
      return v === videoId && (tlang ? base(tl) === base(tlang) : !tl) && (!lang || l === lang || base(l) === base(lang));
    });
    return hit ? hit[1] : "";
  }
  function onCaptionBody(url, body) {
    if (!body || body.length < 20) return;
    const v = vidFromUrl(url);
    if (!v) return;
    const { lang, tlang } = langsFromUrl(url);
    captured[`${v}|${lang}|${tlang}`] = body;
    if (!tlang) capturedUrls[`${v}|${lang}`] = url;
    window.postMessage({ source: SRC_OUT, type: "captions", videoId: v, lang, body }, "*");
  }
  const isTimedText = (u) => typeof u === "string" && u.includes("/api/timedtext");

  // --- XHR hook
  const XO = XMLHttpRequest.prototype.open;
  const XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, url) {
    this.__lvUrl = String(url);
    return XO.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    if (isTimedText(this.__lvUrl)) {
      this.addEventListener("load", () => {
        try {
          const t = this.responseType === "" || this.responseType === "text" ? this.responseText : null;
          if (t) onCaptionBody(this.__lvUrl, t);
        } catch {}
      });
    }
    return XS.apply(this, arguments);
  };

  // --- fetch hook
  const F = window.fetch;
  window.fetch = function (input, init) {
    const url = typeof input === "string" ? input : input && input.url;
    const p = F.apply(this, arguments);
    if (isTimedText(url)) {
      p.then((r) => r.clone().text().then((t) => onCaptionBody(url, t))).catch(() => {});
    }
    return p;
  };

  const player = () => document.getElementById("movie_player");

  function playerInfo() {
    const pl = player();
    if (!pl || !pl.getVideoData) return null;
    const vd = pl.getVideoData() || {};
    let tracks = [], defaultIdx = -1;
    try {
      const pr = pl.getPlayerResponse && pl.getPlayerResponse();
      const tl = pr?.captions?.playerCaptionsTracklistRenderer || {};
      const raw = tl.captionTracks || [];
      const at = (tl.audioTracks || [])[tl.defaultAudioTrackIndex || 0];
      if (at && Number.isInteger(at.defaultCaptionTrackIndex)) defaultIdx = at.defaultCaptionTrackIndex;
      tracks = raw.map((t) => ({
        baseUrl: t.baseUrl,
        languageCode: t.languageCode,
        kind: t.kind || "",
        vssId: t.vssId || "",
        name: t.name?.simpleText || t.name?.runs?.map((r) => r.text).join("") || t.languageCode,
      }));
    } catch {}
    // during in-app navigation the player can briefly report the new id with the old video's data
    let stale = false;
    try {
      const pr = pl.getPlayerResponse && pl.getPlayerResponse();
      const rid = pr?.videoDetails?.videoId;
      stale = !!(rid && rid !== vd.video_id);
    } catch {}
    return {
      stale,
      videoId: vd.video_id,
      title: vd.title || document.title.replace(/ - YouTube$/, ""),
      author: vd.author || "",
      duration: pl.getDuration ? pl.getDuration() : 0,
      tracks,
      defaultIdx,
    };
  }

  async function fetchTrack(baseUrl) {
    const u = new URL(baseUrl, location.href);
    u.searchParams.set("fmt", "json3");
    const r = await F.call(window, u.toString(), { credentials: "include" });
    return r.ok ? await r.text() : "";
  }

  // Turn captions on through the player API so it fetches them (with its token),
  // then put the user's caption setting back as it was.
  async function forceCaptions(languageCode, videoId, tlang = "") {
    if (findCaptured(videoId, languageCode, tlang)) return true;
    const pl = player();
    if (!pl) return false;
    let before = {};
    try { before = pl.getOption("captions", "track") || {}; } catch {}
    try { pl.loadModule("captions"); } catch {}
    try { pl.setOption("captions", "track", tlang ? { languageCode, translationLanguage: { languageCode: tlang } } : { languageCode }); } catch {}
    const t0 = Date.now();
    while (Date.now() - t0 < 3500) {
      if (findCaptured(videoId, languageCode, tlang)) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    try {
      if (!before.languageCode) {
        pl.setOption("captions", "track", {});
        pl.unloadModule && pl.unloadModule("captions");
      } else pl.setOption("captions", "track", before);
    } catch {}
    return true;
  }

  // YouTube's machine translation of a caption track: reuse the URL the player fetched (with its token)
  // and add tlang, else the track URL, else let the player download it.
  async function fetchTranslated(videoId, lang, tlang, baseUrl) {
    const hit = findCaptured(videoId, lang, tlang);
    if (hit) return hit;
    const urls = [capturedUrls[`${videoId}|${lang}`], baseUrl].filter(Boolean);
    for (const src of urls) {
      try {
        const u = new URL(src, location.href);
        u.searchParams.set("tlang", tlang);
        u.searchParams.set("fmt", "json3");
        const r = await F.call(window, u.toString(), { credentials: "include" });
        const t = r.ok ? await r.text() : "";
        if (t && t.length > 20) return t;
      } catch {}
    }
    await forceCaptions(lang, videoId, tlang);
    return findCaptured(videoId, lang, tlang);
  }

  window.addEventListener("message", async (e) => {
    const d = e.data;
    if (e.source !== window || !d || d.source !== SRC_IN) return;
    const reply = (payload) =>
      window.postMessage({ source: SRC_OUT, type: "reply", reqId: d.reqId, ...payload }, "*");
    try {
      if (d.type === "playerInfo") reply({ info: playerInfo() });
      else if (d.type === "captured") reply({ body: findCaptured(d.videoId, d.lang) });
      else if (d.type === "fetchTrack") reply({ body: await fetchTrack(d.baseUrl) });
      else if (d.type === "forceCaptions") {
        await forceCaptions(d.languageCode, d.videoId);
        reply({ body: findCaptured(d.videoId, d.languageCode) });
      } else if (d.type === "fetchTranslated") {
        reply({ body: await fetchTranslated(d.videoId, d.lang, d.tlang, d.baseUrl) });
      } else if (d.type === "seek") {
        const pl = player();
        if (pl && pl.seekTo) pl.seekTo(d.t, true);
        reply({});
      }
    } catch (err) {
      reply({ error: String(err) });
    }
  });
})();
