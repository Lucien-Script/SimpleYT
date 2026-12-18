const DEF = {
  provider: "meta",
  keys: { gemini: "", anthropic: "", meta: "", openai: "" },
  models: { gemini: "gemini-3.6-flash", anthropic: "claude-haiku-5-5", meta: "muse-ember-1.1", openai: "" },
  openaiBase: "https://api.openai.com/v1",
  labelLanguage: "English", chunkSec: 150, lookaheadMin: 10, autoOpen: false, geminiEffort: "low", metaEffort: "low", visualStyle: "mixed",
};
const $ = (id) => document.getElementById(id);
const P = ["gemini", "anthropic", "meta", "openai"];

function showProv() {
  document.querySelectorAll(".prov").forEach((d) => d.classList.toggle("on", d.dataset.p === $("provider").value));
}

chrome.storage.local.get("lvSettings", ({ lvSettings }) => {
  const s = { ...DEF, ...(lvSettings || {}) };
  s.keys = { ...DEF.keys, ...(lvSettings?.keys || {}) };
  s.models = { ...DEF.models, ...(lvSettings?.models || {}) };
  $("provider").value = s.provider;
  P.forEach((p) => { $("key_" + p).value = s.keys[p]; $("model_" + p).value = s.models[p]; });
  $("openaiBase").value = s.openaiBase;
  $("labelLanguage").value = s.labelLanguage || "English";
  $("visualStyle").value = s.visualStyle || "mixed";
  $("chunkSec").value = s.chunkSec;
  $("lookaheadMin").value = s.lookaheadMin;
  $("autoOpen").checked = !!s.autoOpen;
  $("effort_gemini").value = s.geminiEffort || "low";
  $("effort_meta").value = s.metaEffort || "low";
  showProv();
});
$("provider").onchange = showProv;

$("save").onclick = async () => {
  const s = {
    provider: $("provider").value,
    keys: Object.fromEntries(P.map((p) => [p, $("key_" + p).value.trim()])),
    models: Object.fromEntries(P.map((p) => [p, $("model_" + p).value.trim()])),
    openaiBase: $("openaiBase").value.trim() || DEF.openaiBase,
    labelLanguage: $("labelLanguage").value,
    visualStyle: $("visualStyle").value,
    chunkSec: Math.max(60, Math.min(600, +$("chunkSec").value || DEF.chunkSec)),
    lookaheadMin: Math.max(2, Math.min(240, +$("lookaheadMin").value || DEF.lookaheadMin)),
    autoOpen: $("autoOpen").checked,
    geminiEffort: $("effort_gemini").value,
    metaEffort: $("effort_meta").value,
  };
  if (s.provider === "openai") {
    try {
      const origin = new URL(s.openaiBase).origin + "/*";
      const ok = await chrome.permissions.request({ origins: [origin] });
      if (!ok) { $("saved").textContent = "Permission for that URL was refused."; return; }
    } catch { $("saved").textContent = "Invalid base URL."; return; }
  }
  chrome.storage.local.set({ lvSettings: s }, () => {
    $("saved").textContent = "Saved. Reopen the panel (↻) to apply.";
    setTimeout(() => ($("saved").textContent = ""), 3000);
  });
};

$("test").onclick = () => {
  $("testout").textContent = "Testing the saved settings…";
  chrome.runtime.sendMessage({ type: "test" }, (r) => {
    if (!r) { $("testout").textContent = "No answer from the extension."; return; }
    $("testout").textContent = r.ok
      ? `OK · ${r.provider} / ${r.model} · ${r.ms} ms\n${r.reply}`
      : `FAILED · ${r.provider} / ${r.model}\n${r.error}`;
  });
};
