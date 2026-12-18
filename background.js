// Service worker: LLM calls (keys never touch the page), toolbar/shortcut toggling.

const DEFAULT_SETTINGS = {
  provider: "meta",
  keys: { gemini: "", anthropic: "", meta: "", openai: "" },
  models: { gemini: "gemini-3.6-flash", anthropic: "claude-haiku-5-5", meta: "muse-ember-1.1", openai: "" },
  openaiBase: "https://api.openai.com/v1",
  labelLanguage: "English",
  chunkSec: 150,
  lookaheadMin: 10,
  autoOpen: false,
  geminiEffort: "low",
  metaEffort: "low",
  visualStyle: "mixed", // "mixed": the model picks a layout or draws its own SVG; "free": mostly drawings; "classic": fixed layouts only
};

async function getSettings() {
  const { lvSettings } = await chrome.storage.local.get("lvSettings");
  const s = { ...DEFAULT_SETTINGS, ...(lvSettings || {}) };
  s.keys = { ...DEFAULT_SETTINGS.keys, ...(lvSettings?.keys || {}) };
  s.models = { ...DEFAULT_SETTINGS.models, ...(lvSettings?.models || {}) };
  return s;
}

const SYSTEM = `You turn a slice of a video transcript into a storyboard of simple animated explainer diagrams.
The diagrams are shown next to the video, in sync with it, so a viewer can SEE what is being talked about.

Return JSON only: {"scenes":[Scene,...]}
Scene = {
  "start": number,            // seconds, from the [timestamps]
  "end": number,
  "title": string,            // <= 7 words, what this part is about
  "layout": "flow"|"cycle"|"hub"|"tree"|"compare"|"list"|"timeline"|"stat"|"graph",
  "nodes": [ { "id": "a", "label": "<=3 words", "icon": "one emoji", "at": seconds, "kw": ["word", ...], "sub": "optional <=3 words", "group": 0|1 } ],
  "edges": [ { "from": "a", "to": "b", "label": "optional <=2 words", "at": seconds } ],
  "groups": ["left title","right title"],          // compare only
  "stat": { "value": "42%", "caption": "<=6 words", "at": seconds }   // stat only
}

Rules
- Scenes are consecutive and cover the whole slice: first start = slice start, each end = next start, last end = slice end.
- A new scene when the idea changes; typical length 12-45 s. Never longer than 60 s.
- 2 to 6 nodes per scene: the concrete concepts, people, objects, places, numbers being discussed.
- "icon": ONE emoji that depicts the node concretely (🧠 brain, 🏭 factory, 💰 money, 🧬 DNA, 🇫🇷 France, 👩‍🔬 scientist...). Never reuse the same emoji twice in a scene.
- "at": the timestamp of the line where that node is first said. This drives a progressive reveal, so be precise and use different times when things are said at different times.
- "kw": 1-3 lowercase words copied verbatim from the transcript that, when spoken, mean this node is being discussed (used for live highlighting).
- Pick the layout that matches how the speaker structures the idea:
  flow = process or cause -> effect chain (edges in order); cycle = loop/feedback; hub = one central topic (FIRST node) with aspects around it;
  tree = categories / parent -> children (edges from parent to child); compare = contrast, pros/cons, before/after, A vs B (set groups and node.group 0/1);
  list = enumeration without relations; timeline = chronology (sub = year/date); stat = one striking number (fill stat, nodes optional);
  graph = several entities with specific relations (edges with labels).
- Edges only where a relation is actually stated; edge "at" = when it is stated.
- Small talk, intros, ads: still make a scene (e.g. hub with the speaker 🎙️ and the topic), keep it simple.
- Labels must be short and concrete. No sentences.`;

// Prompt for "mixed" and "free" styles: the fixed layouts plus "draw", where the model writes its own SVG.
const SYSTEM_FREE = (free) => `You turn a slice of a video transcript into a storyboard of animated explainer visuals.
They are shown next to the video, in sync with it, so a viewer can SEE what is being talked about.

Return JSON only: {"scenes":[Scene,...]}
Scene = {
  "start": number,            // seconds, from the [timestamps]
  "end": number,
  "title": string,            // <= 7 words, what this part is about
  "layout": "draw"|"flow"|"cycle"|"hub"|"tree"|"compare"|"list"|"timeline"|"stat"|"graph",
  "svg": string,              // draw only: your own picture, see below
  "nodes": [ { "id": "a", "label": "<=3 words", "icon": "one emoji", "at": seconds, "kw": ["word", ...], "sub": "optional <=3 words", "group": 0|1 } ],
  "edges": [ { "from": "a", "to": "b", "label": "optional <=2 words", "at": seconds } ],
  "groups": ["left title","right title"],          // compare only
  "stat": { "value": "42%", "caption": "<=6 words", "at": seconds }   // stat only
}

You are free to show each idea however a viewer will grasp it fastest.
${free
  ? "Draw most scenes yourself (layout draw). Use a fixed layout only when the idea really is a plain chain, list or set of relations."
  : "For each scene, pick a fixed layout or draw your own picture, whichever shows the idea best. Vary through the video, do not repeat the same look scene after scene."}

YOUR OWN PICTURE: layout "draw"
Use it whenever a picture beats icons in circles. Ideas, not a menu: a quantity rising or falling (curve, bars), a part of a whole (pie, stacked bar, a glass filling up), a trade-off (a scale tipping), big vs tiny, a place or a route (rough map, arrow path), a mechanism (gears, pipes, levers, a circuit), a physical process (heat, flow, growth), levels (stairs, pyramid), a funnel, a person or a crowd reacting, a metaphor the speaker uses, before/after, a short formula, a sketch of the object being discussed. Invent.
"svg" = the INNER content of <svg viewBox="0 0 480 300"> (no <svg> tag). Use single quotes for attributes so the JSON string needs no escaping.
- Dark background (#11131a). Set fill and stroke on every shape. Palette: #7aa2f7 #9ece6a #e0af68 #f7768e #bb9af7 #7dcfff, text #e6e9f2, lines #5d6680. Other colours are fine.
- Elements: g rect circle ellipse line polyline polygon path text tspan defs linearGradient radialGradient stop marker clipPath mask use, and SMIL animate animateTransform animateMotion set. Emoji inside <text> are welcome (font-size 24 to 70 makes good pictograms). No images, scripts, <style> or foreignObject.
- data-at='seconds' (a timestamp from the slice) on a <g>, <text> or shape makes it appear when that thing is said. Build the picture up step by step, like a teacher drawing on a board. Without data-at an element shows from the scene start.
- data-draw on a line, path or outlined shape draws its stroke in as it appears.
- data-kw='word,word' (lowercase words copied from the transcript): the element glows while those words are spoken.
- Motion: class='spin', 'pulse', 'float', 'shake', 'blink' or 'flow' (dashes running along a line), or SMIL. SMIL inside a data-at element starts when that element appears. Motion must mean something (a wheel turning, money flowing), not decorate.
- Text: few words, font-size 12 to 30, everything inside 480x300, nothing overlapping.
- Keep each svg under about 2500 characters. Leave out nodes and edges in draw scenes.

Format example only (a price rising then crashing). Do not copy the picture:
{"start":120,"end":146,"title":"Boom then crash","layout":"draw","svg":"<line x1='40' y1='262' x2='450' y2='262' stroke='#5d6680' stroke-width='2'/><path data-at='121.5' data-draw d='M40,250 L130,228 L210,175 L290,85 L320,62' fill='none' stroke='#9ece6a' stroke-width='4' data-kw='rose,boom'/><text data-at='125' x='328' y='56' font-size='28'>🚀</text><path data-at='133' data-draw d='M320,62 L360,205 L450,218' fill='none' stroke='#f7768e' stroke-width='4' data-kw='crash,fell'/><text data-at='134.2' x='372' y='192' fill='#f7768e' font-size='22' font-weight='700'>-70%</text>"}

FIXED LAYOUTS
- 2 to 6 nodes: the concrete concepts, people, objects, places, numbers being discussed.
- "icon": ONE emoji that depicts the node concretely (🧠 brain, 🏭 factory, 💰 money, 🧬 DNA, 🇫🇷 France, 👩‍🔬 scientist...). Never reuse the same emoji twice in a scene.
- "at": the timestamp of the line where that node is first said. This drives a progressive reveal, so be precise and use different times when things are said at different times.
- "kw": 1-3 lowercase words copied verbatim from the transcript that, when spoken, mean this node is being discussed (used for live highlighting).
- flow = process or cause -> effect chain (edges in order); cycle = loop/feedback; hub = one central topic (FIRST node) with aspects around it;
  tree = categories / parent -> children (edges from parent to child); compare = contrast, pros/cons, before/after, A vs B (set groups and node.group 0/1);
  list = enumeration without relations; timeline = chronology (sub = year/date); stat = one striking number (fill stat, nodes optional);
  graph = several entities with specific relations (edges with labels).
- Edges only where a relation is actually stated; edge "at" = when it is stated.

EVERY SCENE
- Scenes are consecutive and cover the whole slice: first start = slice start, each end = next start, last end = slice end.
- A new scene when the idea changes; typical length 12-45 s. Never longer than 60 s.
- Small talk, intros, ads: still make a scene, keep it simple.
- Titles, labels and texts must be short and concrete. No sentences.`;

const systemFor = (style) => (style === "classic" ? SYSTEM : SYSTEM_FREE(style === "free"));

function userPrompt(p) {
  return `Video: "${p.title}"${p.author ? ` by ${p.author}` : ""}
Slice: ${p.start.toFixed(1)} s to ${p.end.toFixed(1)} s${p.prevTitle ? `\nPrevious scene: "${p.prevTitle}"` : ""}
Write titles and labels in ${p.labelName || "the language of the transcript"}, even if the transcript is in another language.
${p.context ? `\nJust before this slice (context only, no scenes for it): ${p.context}\n` : ""}
Transcript slice:
${p.lines}`;
}

const OVERVIEW_SYSTEM = `You give the gist of a video as ONE hub diagram, shown while the detailed visuals load.
Return JSON only:
{"title": "<= 6 words", "center": {"label": "<= 3 words, the video's subject", "icon": "one emoji"},
 "nodes": [ {"label": "<= 3 words", "icon": "one emoji", "kw": ["1-3 lowercase words from the transcript"]} ]}
4 to 6 nodes: the main topics or people the video covers, in the order they come. One concrete emoji each, no repeats. No sentences.`;

function overviewPrompt(p) {
  const m = Math.round((p.duration || 0) / 60);
  return `Video: "${p.title}"${p.author ? ` by ${p.author}` : ""}${m ? ` (${m} min)` : ""}
Write the title and labels in ${p.labelName || "the language of the transcript"}.

Transcript sample (start of the video, then spread lines):
${p.sample}`;
}

function parseJson(text) {
  if (!text) throw new Error("empty response");
  let t = text.replace(/```(?:json)?/g, "").trim();
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b < 0) throw new Error("no JSON in response");
  const j = JSON.parse(t.slice(a, b + 1));
  return Array.isArray(j) ? j : j.scenes || [];
}

class ApiError extends Error {
  constructor(msg, fatal) { super(msg); this.fatal = fatal; }
}

async function httpJson(url, opts) {
  const r = await fetch(url, opts);
  const txt = await r.text();
  if (!r.ok) {
    let m = txt;
    try { const j = JSON.parse(txt); m = j.error?.message || j.error?.type || txt; } catch {}
    const fatal = r.status === 401 || r.status === 403 || r.status === 404;
    const err = new ApiError(`${r.status}: ${String(m).slice(0, 220)}`, fatal);
    err.status = r.status;
    if (r.status === 429) {
      const ra = +r.headers.get("retry-after");
      const m1 = /retry in ([\d.]+)\s*s/i.exec(txt) || /"retryDelay":\s*"(\d+)s"/.exec(txt);
      err.retryAfter = Math.min(120, Math.max(5, ra || (m1 ? +m1[1] : 20)));
      // a daily / free-tier quota that is used up won't come back in seconds
      if (/per day|daily|quota exceeded.*day|RESOURCE_EXHAUSTED.*day/i.test(txt)) err.daily = true;
    }
    throw err;
  }
  return JSON.parse(txt);
}

const thinkingRefused = new Set(); // "model|level" pairs the API rejected; those calls use the model default

async function callLLM(s, system, user) {
  const p = s.provider;
  const key = s.keys[p];
  const model = s.models[p];
  if (!key && p !== "openai") throw new ApiError("No API key set", true);
  if (!model) throw new ApiError("No model set in settings", true);

  if (p === "gemini") {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const level = s.geminiEffort || "low";
    const req = (thinking) => httpJson(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.4,
          ...(thinking ? { thinkingConfig: { thinkingLevel: level } } : {}),
        },
      }),
    });
    const tkey = `${model}|${level}`;
    let j;
    if (level !== "model" && !thinkingRefused.has(tkey)) {
      try { j = await req(true); }
      catch (e) { if (!String(e.message).startsWith("400")) throw e; thinkingRefused.add(tkey); }
    }
    if (!j) j = await req(false);
    const parts = j.candidates?.[0]?.content?.parts || [];
    return parts.filter((x) => !x.thought).map((x) => x.text || "").join("");
  }

  if (p === "anthropic") {
    const j = await httpJson("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({ model, max_tokens: 12000, system, messages: [{ role: "user", content: user }] }),
    });
    return (j.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
  }

  if (p === "meta") {
    // Meta Model API: OpenAI-compatible Chat Completions, effort via reasoning_effort
    const effort = s.metaEffort || "low";
    return chatCompletions("https://api.meta.ai/v1", key, model, system, user, effort === "model" ? null : effort);
  }

  // OpenAI-compatible (OpenAI, OpenRouter, Groq, local servers...)
  return chatCompletions(s.openaiBase || "https://api.openai.com/v1", key, model, system, user, null);
}

// Chat Completions with graceful degradation: if the server answers 400, drop the optional
// fields one by one (JSON mode, then reasoning effort) and remember what this model refused.
const refusedFields = new Set(); // "base|model|field"
async function chatCompletions(base, key, model, system, user, effort) {
  base = base.replace(/\/+$/, "");
  const headers = { "content-type": "application/json" };
  if (key) headers.authorization = `Bearer ${key}`;
  const optional = [["response_format", { type: "json_object" }]];
  if (effort) optional.push(["reasoning_effort", effort]);
  const tag = (f) => `${base}|${model}|${f}`;
  let active = optional.filter(([f]) => !refusedFields.has(tag(f)));
  for (;;) {
    const body = { model, messages: [{ role: "system", content: system }, { role: "user", content: user }] };
    for (const [f, v] of active) body[f] = v;
    try {
      const j = await httpJson(`${base}/chat/completions`, { method: "POST", headers, body: JSON.stringify(body) });
      return j.choices?.[0]?.message?.content || "";
    } catch (e) {
      if (!String(e.message).startsWith("400") || !active.length) throw e;
      // drop the field the error names (reasoning / response_format / json), else the first one
      const msg = String(e.message).toLowerCase();
      let i = active.findIndex(([f]) => msg.includes(f) || (f === "reasoning_effort" && msg.includes("reasoning")) || (f === "response_format" && msg.includes("json")));
      if (i < 0) i = 0;
      refusedFields.add(tag(active[i][0]));
      active.splice(i, 1);
    }
  }
}

// ---- output language guard: labels must be in the requested language's writing system
const SCRIPT_RE = {
  arab: /[\u0600-\u06FF]/g, cyr: /[\u0400-\u04FF]/g, cjk: /[\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/g,
  hebr: /[\u0590-\u05FF]/g, deva: /[\u0900-\u097F]/g, greek: /[\u0370-\u03FF]/g, thai: /[\u0E00-\u0E7F]/g,
  latin: /[A-Za-z\u00C0-\u024F]/g,
};
const NAME_SCRIPT = {
  english: "latin", french: "latin", german: "latin", spanish: "latin", italian: "latin", portuguese: "latin", dutch: "latin",
  polish: "latin", turkish: "latin", vietnamese: "latin", indonesian: "latin", swedish: "latin", danish: "latin", norwegian: "latin",
  finnish: "latin", czech: "latin", romanian: "latin", hungarian: "latin", catalan: "latin",
  chinese: "cjk", japanese: "cjk", korean: "cjk", arabic: "arab", persian: "arab", urdu: "arab",
  russian: "cyr", ukrainian: "cyr", bulgarian: "cyr", hebrew: "hebr", hindi: "deva", greek: "greek", thai: "thai",
};
function scriptOf(text) {
  let best = null, n = 0;
  for (const [k, re] of Object.entries(SCRIPT_RE)) { const c = (text.match(re) || []).length; if (c > n) { n = c; best = k; } }
  return best;
}
// texts written inside a free drawing
function svgTexts(svg) {
  return [...String(svg || "").matchAll(/>([^<>]+)</g)].map((m) => m[1].replace(/&[a-z#0-9]+;/gi, " ").trim()).filter(Boolean);
}
function sceneStrings(scenes) {
  return (scenes || []).flatMap((s) => [s.title, ...(s.nodes || []).map((n) => n.label), ...(s.groups || []), s.stat?.caption, ...svgTexts(s.svg)]);
}
// true if any title / label is written in another script than the requested language uses
function wrongLanguage(strings, labelName) {
  const expected = NAME_SCRIPT[String(labelName || "").toLowerCase().split(/[\s(]/)[0]];
  if (!expected) return false;
  return strings.filter(Boolean).some((s) => { const sc = scriptOf(String(s)); return sc && sc !== expected; });
}
const fixLang = (labelName) =>
  `\n\nIMPORTANT: your previous answer was not in ${labelName}. Every title, label, group name, caption and text inside a drawing MUST be written in ${labelName}. Translate them.`;

// Retries transient errors once. Rate limits are returned at once with a delay, so the caller can pause.
async function withRetry(fn) {
  let lastErr;
  for (let i = 0; i < 2; i++) {
    try { return await fn(); }
    catch (e) {
      lastErr = e;
      if (e.fatal) return { error: e.message, fatal: true };
      if (e.status === 429) return { error: e.message, rateLimited: true, retryAfter: e.retryAfter || 20, daily: !!e.daily };
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  return { error: lastErr ? lastErr.message : "failed" };
}

async function storyboard(payload) {
  const s = await getSettings();
  return withRetry(async () => {
    const user = userPrompt(payload);
    const system = systemFor(s.visualStyle);
    let scenes = parseJson(await callLLM(s, system, user));
    for (let i = 0; i < 2 && wrongLanguage(sceneStrings(scenes), payload.labelName); i++) {
      scenes = parseJson(await callLLM(s, system, user + fixLang(payload.labelName)));
    }
    if (wrongLanguage(sceneStrings(scenes), payload.labelName)) throw new Error(`model kept answering in another language than ${payload.labelName}`);
    return { scenes };
  });
}

function parseObj(txt) {
  const t = String(txt || "").replace(/```(?:json)?/g, "");
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b < 0) throw new Error("no JSON in response");
  return JSON.parse(t.slice(a, b + 1));
}

async function overview(payload) {
  const s = await getSettings();
  return withRetry(async () => {
    const user = overviewPrompt(payload);
    let o = parseObj(await callLLM(s, OVERVIEW_SYSTEM, user));
    const strs = [o.title, o.center?.label, ...(o.nodes || []).map((n) => n.label)];
    for (let i = 0; i < 2 && wrongLanguage(strs, payload.labelName); i++) {
      o = parseObj(await callLLM(s, OVERVIEW_SYSTEM, user + fixLang(payload.labelName)));
      strs.splice(0, strs.length, o.title, o.center?.label, ...(o.nodes || []).map((n) => n.label));
    }
    if (wrongLanguage(strs, payload.labelName)) throw new Error(`model kept answering in another language than ${payload.labelName}`);
    return { overview: o };
  });
}

// "Test" button in the settings page
async function testConnection() {
  const s = await getSettings();
  const t0 = Date.now();
  try {
    const txt = await callLLM(s, "Reply with JSON only.", 'Return {"ok": true, "lang": "English"}');
    const effort = s.provider === "meta" ? ` · effort ${s.metaEffort || "low"}` : s.provider === "gemini" ? ` · effort ${s.geminiEffort || "low"}${thinkingRefused.has(`${s.models.gemini}|${s.geminiEffort || "low"}`) ? " (refused by model, using default)" : ""}` : "";
    return { ok: true, ms: Date.now() - t0, provider: s.provider, model: s.models[s.provider] + effort, reply: String(txt).slice(0, 120) };
  } catch (e) {
    return { ok: false, provider: s.provider, model: s.models[s.provider], error: e.message };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "storyboard") { storyboard(msg.payload).then(sendResponse); return true; }
  if (msg.type === "overview") { overview(msg.payload).then(sendResponse); return true; }
  if (msg.type === "test") { testConnection().then(sendResponse); return true; }
  if (msg.type === "hasKey") {
    getSettings().then((s) => sendResponse({ ok: !!(s.keys[s.provider] || (s.provider === "openai" && s.openaiBase && s.models.openai)) }));
    return true;
  }
  if (msg.type === "openOptions") { chrome.runtime.openOptionsPage(); sendResponse({}); }
});

function toggle(tab) {
  if (tab && tab.id != null) chrome.tabs.sendMessage(tab.id, { type: "toggle" }).catch(() => {});
}
chrome.action.onClicked.addListener(toggle);
chrome.commands.onCommand.addListener(async (cmd) => {
  if (cmd !== "toggle-panel") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  toggle(tab);
});
chrome.runtime.onInstalled.addListener((d) => { if (d.reason === "install") chrome.runtime.openOptionsPage(); });
