# SimpleYT

YouTube, but it draws what they're saying. A Chrome extension (Manifest V3) that shows icons, diagrams and drawings in a panel beside a YouTube video, in sync with what is being said, second by second.

![SimpleYT drawing a heat pump while the video explains it](docs/demo.gif)

- Each part appears the second it is said and glows while it is being discussed.
- The AI picks a layout (flow, timeline, comparison...) or draws its own picture.
- Visuals and the live caption line in 15 languages, whatever language the video is in.
- Bring your own API key: Meta Muse Ember, Google Gemini (a free key works), Anthropic Claude, or any OpenAI-compatible endpoint, local models included.
- No account and no server: the transcript goes straight from your browser to the provider you choose.

## Install (from source)
1. Clone or download this repo, then open `chrome://extensions`, turn on **Developer mode** and click **Load unpacked** on the repo folder.
2. The settings page opens. Pick a provider (Meta Muse Ember by default, or Gemini, Claude or any OpenAI-compatible endpoint), paste a key and save. Meta key: https://dev.meta.ai/ (API keys tab). A free Gemini key: https://aistudio.google.com/api-keys. For Gemini you can also pick the effort (thinking level): low by default, minimal, medium or high. Meta Muse Ember (key at https://dev.meta.ai/, API keys tab) is the cheapest option and has the same effort setting.
3. Open a video and click the toolbar icon, or press **Alt+Shift+V**.

## How it works
1. **Transcript** (`transcript.js`, `page-bridge.js`). The extension tries four ways to get the transcript, in order:
   - captions the YouTube player already downloaded, which `page-bridge.js` captures from inside the page;
   - a direct `json3` fetch of the caption track;
   - turning captions on through the player API, capturing that download, then putting your caption setting back as it was;
   - scraping the "Show transcript" panel.

   For auto-generated captions, it also keeps the timing of each word.
2. **Start-up, then storyboard prepared ahead** (`background.js`).
   - **Start-up:** as soon as the transcript is in, one quick call returns the video's main topics as a hub diagram. It shows within about a second and stays up while the detailed visuals load, or after you jump to a part that isn't ready yet.
   - **Slices from the playhead:** the transcript is sent in slices that start where you are in the video. The first slice is 30 s, so the first scenes arrive fast. Slices get longer further ahead, up to 150 s, and visuals are prepared up to 10 min ahead.
   - **What a scene holds:** `start` and `end` times, a `layout` (flow, cycle, hub, tree, compare, list, timeline, stat, graph or draw), up to 6 `nodes` (each with an emoji icon, a short label, `at` = the second it is first said, and `kw` = spoken keywords), and `edges`.
   - **Own drawings (`draw`):** the model can also draw a scene itself as SVG (a curve rising, a scale tipping, gears, a map, a funnel...). Parts appear at their `data-at` second, `data-draw` strokes draw themselves in, `data-kw` parts glow when their words are spoken, and `spin` / `pulse` / `float` / `shake` / `blink` / `flow` classes or SMIL add motion. `renderer.js` rebuilds the SVG from a whitelist (no scripts, images, styles or outside links) before showing it.
   - **Drawing freedom** (settings): *Mixed* (default) lets the model pick a layout or draw per scene, *Free* makes it draw most scenes, *Classic* keeps the fixed layouts only. Each style has its own cache.
   - **Cache:** results are cached per video in `chrome.storage`. Gemini runs with low thinking by default to keep calls fast (changeable in the settings).
   - **Language:** the spoken language comes from YouTube's auto-generated track or the default track. Every transcript source is checked against it by writing system, so an Arabic transcript is never accepted for an English video. Labels are in English by default; pick another language in the panel header or the settings. Every answer is checked, and saved visuals in another language are never shown. The live line at the bottom follows the same language: when the transcript is in another one, it shows the video's own captions in that language, or YouTube's caption translation ("Same as video" keeps the original). Highlighting still uses the original words. Hover the status text to see which caption sources were used.
3. **Live loop** (`content.js`, `renderer.js`). Five times a second, the loop reads `video.currentTime` and:
   - picks the scene for that moment and moves to the next one with a slide;
   - makes each node and edge appear at its `at` time (an edge's line draws itself in);
   - pulses the node whose keywords were spoken in the last 3 s, or the node that just appeared;
   - shows the words being spoken, with the current word highlighted.

   The strip at the bottom shows which slices are ready. Click it to seek.

The panel can be dragged and resized. It follows the video into fullscreen. ↻ regenerates the current video.

## Notes
- Videos with no captions or transcript get no visuals. Adding Whisper or another speech-to-text step would fix that.
- YouTube changes its page structure often. If transcripts stop loading, the selectors in `transcript.js` are the place to look.
- Rough cost on a Flash-class model: about 1k tokens in and 1.5k tokens out per 150 s slice.

## Files
- `manifest.json`: Manifest V3 declaration
- `background.js`: settings, prompts, LLM calls (Gemini, Claude, Meta, OpenAI-compatible), language checks
- `content.js`: panel UI, slice planning, cache, live loop
- `renderer.js`: SVG renderer for the fixed layouts and the sanitised free drawings
- `transcript.js`, `page-bridge.js`: transcript capture and caption translation
- `options.html`, `options.js`: settings page

## Screenshots
![A free drawing of a heat pump](docs/screenshot-drawing.png)
![A timeline diagram](docs/screenshot-timeline.png)

## Privacy
See [PRIVACY.md](PRIVACY.md). In short: settings and your API key stay in your browser, and the transcript of the video you watch is sent only to the AI provider you selected.

## Contributing
Issues and pull requests are welcome. If a video gives bad visuals, open an issue with its link, the provider and model, and the drawing mode.

## License
[MIT](LICENSE)
