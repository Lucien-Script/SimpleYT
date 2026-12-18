// SVG renderer: turns one storyboard scene into an animated diagram,
// then reveals / highlights its parts as playback time moves.
(() => {
  const NS = "http://www.w3.org/2000/svg";
  const W = 480, H = 300;
  const COLORS = ["#7aa2f7", "#9ece6a", "#e0af68", "#f7768e", "#bb9af7", "#7dcfff"];
  const LAYOUTS = ["flow", "cycle", "hub", "tree", "compare", "list", "timeline", "stat", "graph", "draw"];

  function el(tag, attrs = {}, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  function wrap(s, max = 14, maxLines = 2) {
    const words = String(s || "").split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = "";
    for (const w of words) {
      if (!cur) cur = w;
      else if ((cur + " " + w).length <= max) cur += " " + w;
      else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    if (lines.length > maxLines) {
      const keep = lines.slice(0, maxLines);
      keep[maxLines - 1] = keep[maxLines - 1].slice(0, max - 1) + "…";
      return keep;
    }
    return lines.map((l) => (l.length > max + 2 ? l.slice(0, max + 1) + "…" : l));
  }

  function multiline(parent, lines, x, y, attrs, lh) {
    const t = el("text", { x, y, ...attrs }, parent);
    lines.forEach((ln, i) => {
      const sp = el("tspan", { x, dy: i === 0 ? 0 : lh }, t);
      sp.textContent = ln;
    });
    return t;
  }

  // ---------- layouts: return { pos: {id:{x,y,r,style,labelPos}}, edges, deco:fn(svg) }
  function evenX(n, i, pad = 60) {
    return n === 1 ? W / 2 : pad + ((W - 2 * pad) * i) / (n - 1);
  }
  const chain = (nodes) => nodes.slice(1).map((n, i) => ({ from: nodes[i].id, to: n.id }));

  function layout(scene) {
    const N = scene.nodes;
    const n = N.length;
    const pos = {};
    let edges = scene.edges && scene.edges.length ? scene.edges : null;
    let deco = null;
    const L = scene.layout;

    if (L === "flow") {
      if (n <= 4) N.forEach((nd, i) => (pos[nd.id] = { x: evenX(n, i, 70), y: H / 2 - 14, r: 28 }));
      else {
        const a = Math.ceil(n / 2);
        N.forEach((nd, i) => {
          const row = i < a ? 0 : 1, k = row ? i - a : i, m = row ? n - a : a;
          pos[nd.id] = { x: evenX(m, k, 80), y: row ? 205 : 70, r: 25 };
        });
      }
      edges = edges || chain(N);
    } else if (L === "cycle" || L === "graph") {
      const cx = W / 2, cy = H / 2 - 4, rx = n <= 3 ? 120 : 160, ry = 92;
      N.forEach((nd, i) => {
        const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
        pos[nd.id] = { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a), r: 24, labelPos: Math.sin(a) < -0.6 ? "above" : "below" };
      });
      if (L === "cycle") edges = edges || [...chain(N), { from: N[n - 1].id, to: N[0].id }];
      edges = (edges || []).map((e) => ({ ...e, curve: L === "cycle" ? { cx, cy } : null }));
    } else if (L === "hub") {
      const [c, ...rest] = N;
      pos[c.id] = { x: W / 2, y: H / 2 - 10, r: 34, big: true };
      rest.forEach((nd, i) => {
        const a = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(rest.length, 1) + (rest.length === 2 ? Math.PI / 2 : 0);
        pos[nd.id] = { x: W / 2 + 170 * Math.cos(a), y: H / 2 - 10 + 98 * Math.sin(a), r: 22, labelPos: Math.sin(a) < -0.6 ? "above" : "below" };
      });
      edges = edges || rest.map((nd) => ({ from: c.id, to: nd.id }));
    } else if (L === "tree") {
      edges = edges || N.slice(1).map((nd) => ({ from: N[0].id, to: nd.id }));
      const inc = new Set(edges.map((e) => e.to));
      const root = N.find((nd) => !inc.has(nd.id)) || N[0];
      const depth = { [root.id]: 0 };
      const q = [root.id];
      while (q.length) {
        const id = q.shift();
        edges.filter((e) => e.from === id && depth[e.to] == null).forEach((e) => { depth[e.to] = depth[id] + 1; q.push(e.to); });
      }
      N.forEach((nd) => { if (depth[nd.id] == null) depth[nd.id] = 1; });
      const maxD = Math.min(Math.max(...Object.values(depth)), 2);
      const levels = [[], [], []];
      N.forEach((nd) => levels[Math.min(depth[nd.id], 2)].push(nd));
      levels.forEach((lv, d) =>
        lv.forEach((nd, i) => (pos[nd.id] = { x: evenX(lv.length, i, 70), y: maxD === 1 ? [60, 200][d] : [45, 140, 235][d], r: d ? 22 : 28 }))
      );
    } else if (L === "list") {
      const gap = Math.min(50, (H - 30) / n);
      const y0 = (H - gap * (n - 1)) / 2;
      N.forEach((nd, i) => (pos[nd.id] = { x: 60, y: y0 + gap * i, r: 17, style: "row" }));
      edges = [];
    } else if (L === "compare") {
      const groups = scene.groups && scene.groups.length >= 2 ? scene.groups : ["", ""];
      const cols = [[], []];
      N.forEach((nd, i) => cols[nd.group === 1 || nd.group === 0 ? nd.group : i % 2].push(nd));
      cols.forEach((col, c) => {
        const gap = Math.min(54, (H - 80) / Math.max(col.length, 1));
        col.forEach((nd, i) => (pos[nd.id] = { x: c * (W / 2) + 34, y: 78 + gap * i, r: 16, style: "row", maxc: 18 }));
      });
      edges = [];
      deco = (g) => {
        groups.slice(0, 2).forEach((gname, c) => {
          const t = el("text", { x: W / 4 + (c * W) / 2, y: 30, class: "ghead", "text-anchor": "middle", fill: COLORS[c * 3] }, g);
          t.textContent = wrap(gname, 22, 1)[0] || "";
        });
        el("line", { x1: W / 2, y1: 46, x2: W / 2, y2: H - 12, class: "sep" }, g);
        el("circle", { cx: W / 2, cy: 30, r: 13, class: "vs" }, g);
        const v = el("text", { x: W / 2, y: 30, class: "vst", "text-anchor": "middle", "dominant-baseline": "central" }, g);
        v.textContent = "vs";
      };
    } else if (L === "timeline") {
      const y = H / 2 + 6;
      N.forEach((nd, i) => (pos[nd.id] = { x: evenX(n, i, 55), y, r: 20, labelPos: i % 2 ? "below" : "above" }));
      edges = [];
      deco = (g) => {
        el("line", { x1: 18, y1: y, x2: W - 14, y2: y, class: "axis" }, g);
        el("path", { d: `M${W - 14},${y} l-9,-5 v10 z`, class: "axishead" }, g);
      };
    } else if (L === "stat") {
      N.slice(0, 4).forEach((nd, i, arr) => (pos[nd.id] = { x: evenX(arr.length, i, 90), y: 218, r: 22 }));
      edges = [];
    }
    return { pos, edges: edges || [], deco };
  }

  function edgeGeom(a, b, curve) {
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
    const ux = dx / d, uy = dy / d;
    const s = { x: a.x + ux * (a.r + 5), y: a.y + uy * (a.r + 5) };
    const e = { x: b.x - ux * (b.r + 7), y: b.y - uy * (b.r + 7) };
    let c = null;
    if (curve) {
      const mx = (s.x + e.x) / 2, my = (s.y + e.y) / 2;
      const ox = mx - curve.cx, oy = my - curve.cy, od = Math.hypot(ox, oy) || 1;
      c = { x: mx + (ox / od) * d * 0.18, y: my + (oy / od) * d * 0.18 };
    }
    const tan = c ? { x: e.x - c.x, y: e.y - c.y } : { x: e.x - s.x, y: e.y - s.y };
    const ang = Math.atan2(tan.y, tan.x);
    const d3 = c ? `M${s.x},${s.y} Q${c.x},${c.y} ${e.x},${e.y}` : `M${s.x},${s.y} L${e.x},${e.y}`;
    const mid = c ? { x: 0.25 * s.x + 0.5 * c.x + 0.25 * e.x, y: 0.25 * s.y + 0.5 * c.y + 0.25 * e.y } : { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 };
    return { d: d3, end: e, ang, mid };
  }

  function drawNode(g, nd, p, i, color) {
    const ng = el("g", { class: "n", "data-id": nd.id }, g);
    ng.style.setProperty("--c", color);
    el("circle", { cx: p.x, cy: p.y, r: p.r + 7, class: "ring" }, ng);
    el("circle", { cx: p.x, cy: p.y, r: p.r, class: "disc" }, ng);
    const ic = el("text", { x: p.x, y: p.y + 1, class: "ico", "text-anchor": "middle", "dominant-baseline": "central", "font-size": Math.round(p.r * 0.95) }, ng);
    ic.textContent = nd.icon || "•";
    if (p.style === "row") {
      const lines = wrap(nd.label, p.maxc || 30, 2);
      const t = multiline(ng, lines, p.x + p.r + 12, p.y - (lines.length - 1) * 8, { class: "lbl row", "dominant-baseline": "central" }, 16);
      if (nd.sub) { const s = el("text", { x: p.x + p.r + 12, y: p.y + 10 + (lines.length - 1) * 8, class: "sub" }, ng); s.textContent = nd.sub; t.setAttribute("y", p.y - 6 - (lines.length - 1) * 8); }
    } else {
      const lines = wrap(nd.label, p.big ? 16 : 14, 2);
      const above = p.labelPos === "above";
      const ly = above ? p.y - p.r - 12 - (lines.length - 1) * 14 : p.y + p.r + 16;
      multiline(ng, lines, p.x, ly, { class: "lbl" + (p.big ? " big" : ""), "text-anchor": "middle" }, 14);
      if (nd.sub) {
        const sy = above ? ly - 16 : ly + lines.length * 14 + 2;
        const s = el("text", { x: p.x, y: sy, class: "sub", "text-anchor": "middle" }, ng);
        s.textContent = nd.sub;
      }
    }
    return ng;
  }


  // ---------- free drawing ("draw" layout): SVG written by the model, rebuilt element by element
  // from a whitelist (no scripts, images, styles, external links), with timed reveal, draw-in,
  // keyword glow and motion.
  const FX_TAGS = new Set(("g rect circle ellipse line polyline polygon path text tspan textPath defs linearGradient " +
    "radialGradient stop marker clipPath mask use symbol animate animateTransform animateMotion mpath set").split(" "));
  const ANIM_TAGS = new Set(["animate", "animateTransform", "animateMotion", "set"]);
  const NO_WRAP = new Set(["tspan", "textPath", "stop", "mpath", "animate", "animateTransform", "animateMotion", "set"]);
  const STROKED = new Set(["path", "line", "polyline", "polygon", "rect", "circle", "ellipse"]);
  const PRES = ("fill fill-opacity fill-rule stroke stroke-width stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin " +
    "stroke-miterlimit stroke-opacity opacity visibility display paint-order vector-effect font-size font-weight font-style " +
    "font-family text-anchor dominant-baseline alignment-baseline letter-spacing word-spacing stop-color stop-opacity " +
    "marker-start marker-mid marker-end clip-path clip-rule mask").split(" ");
  const FX_ATTRS = new Set(PRES.concat(("id x y x1 y1 x2 y2 cx cy r rx ry fx fy fr width height d points transform pathLength " +
    "dx dy rotate textLength lengthAdjust startOffset offset gradientUnits gradientTransform spreadMethod markerWidth " +
    "markerHeight refX refY orient markerUnits viewBox preserveAspectRatio clipPathUnits maskUnits maskContentUnits " +
    "attributeName attributeType from to by values dur begin end repeatCount repeatDur keyTimes keySplines keyPoints " +
    "calcMode additive accumulate type path restart").split(" ")));
  const STYLE_PROPS = new Set(PRES.concat(["transform", "transform-origin", "transform-box"]));
  const ANIM_BLOCK = /^(href|xlink:href|style|class|id|on|data-)/i;
  // motion helpers: "wrap" ones move a wrapper <g> (so the element's own transform is kept)
  const FX_CLASSES = { spin: "wrap", pulse: "wrap", float: "wrap", shake: "wrap", blink: "self", flow: "self" };
  let fxSeq = 0;

  function cleanStyle(v) {
    return String(v).split(";").map((d) => {
      const i = d.indexOf(":");
      if (i < 0) return "";
      const k = d.slice(0, i).trim().toLowerCase(), val = d.slice(i + 1).trim();
      return STYLE_PROPS.has(k) && val && !/url\((?!#)|[\\@]|expression|javascript/i.test(val) ? `${k}:${val}` : "";
    }).filter(Boolean).join(";");
  }

  // returns the renderer items (kind "n") of the drawing, appended to `svg`
  function drawFree(scene, svg) {
    const pre = `fx${++fxSeq}-`;
    let code = String(scene.svg || "").replace(/^\s*```[a-z]*|```\s*$/gi, "").replace(/<\?xml[^>]*>|<!DOCTYPE[^>]*>/gi, "");
    // an outer <svg> tag is accepted: its viewBox is fitted into ours
    let fit = "";
    const outer = /^\s*<svg\b([^>]*)>/i.exec(code);
    if (outer) {
      code = code.slice(outer[0].length).replace(/<\/svg>\s*$/i, "");
      const vb = /viewBox\s*=\s*["']\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(outer[1]);
      if (vb && +vb[3] > 0 && +vb[4] > 0 && (+vb[3] !== W || +vb[4] !== H || +vb[1] || +vb[2])) {
        const k = Math.min(W / vb[3], H / vb[4]);
        fit = `translate(${(W - vb[3] * k) / 2},${(H - vb[4] * k) / 2}) scale(${k}) translate(${-vb[1]},${-vb[2]})`;
      }
    }
    const src = new DOMParser().parseFromString(`<svg>${code}</svg>`, "text/html").querySelector("svg");
    const ids = new Set(src ? [...src.querySelectorAll("[id]")].map((e) => e.id) : []);
    const fixRefs = (v) => v.replace(/url\(\s*['"]?#([\w.-]+)['"]?\s*\)/g, (m, id) => (ids.has(id) ? `url(#${pre}${id})` : "none"));
    const span = scene.end - scene.start;
    // data-at: absolute seconds; small values that fit the scene length are taken as relative
    const atOf = (raw, inherited) => {
      const a = parseFloat(raw);
      if (!Number.isFinite(a)) return inherited;
      if (a >= scene.start - 1 && a <= scene.end + 1) return a;
      if (a >= 0 && a < scene.start - 1 && a <= span) return scene.start + a;
      return scene.start;
    };

    const root = el("g", { class: "fx", fill: "#e6e9f2", "font-size": 14, transform: fit || null }, svg);
    const defs = el("defs", {}, root);
    defs.innerHTML = `<filter id="${pre}glow" filterUnits="userSpaceOnUse" x="-500" y="-500" width="2000" height="1600"><feGaussianBlur in="SourceGraphic" stdDeviation="3.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
    svg.style.setProperty("--fxglow", `url(#${pre}glow)`);

    const items = [];
    let count = 0;
    const walk = (from, to, ctx) => {
      for (const c of from.childNodes) {
        if (count > 900 || ctx.depth > 24) return;
        if (c.nodeType === 3) {
          if (/^(text|tspan|textPath)$/.test(to.localName)) to.appendChild(document.createTextNode(c.nodeValue));
          continue;
        }
        if (c.nodeType !== 1 || c.namespaceURI !== NS || !FX_TAGS.has(c.localName)) continue;
        count++;
        const tag = c.localName;
        const e = document.createElementNS(NS, tag);
        for (const a of [...c.attributes]) {
          let name = a.name, v = a.value;
          if (name === "xlink:href") name = "href";
          if (name === "href") {
            const id = v.trim().slice(1);
            if (v.trim()[0] === "#" && ids.has(id)) e.setAttribute("href", "#" + pre + id);
            continue;
          }
          if (name === "id") { e.setAttribute("id", pre + v); continue; }
          if (name === "style") { const st = cleanStyle(fixRefs(v)); if (st) e.setAttribute("style", st); continue; }
          if (!FX_ATTRS.has(name)) continue;
          v = fixRefs(v);
          if (/url\((?!#)|javascript:/i.test(v)) continue;
          if (name === "attributeName" && (ANIM_BLOCK.test(v) || !(FX_ATTRS.has(v) || STYLE_PROPS.has(v)))) continue;
          if (name === "begin" || name === "end") v = v.replace(/\b([A-Za-z_][\w-]*)\.(begin|end|repeat)/g, (m, id, ev) => (ids.has(id) ? `${pre}${id}.${ev}` : m));
          e.setAttribute(name, v);
        }
        const cls = (c.getAttribute("class") || "").toLowerCase().split(/\s+/).filter((k) => FX_CLASSES[k]);
        cls.filter((k) => FX_CLASSES[k] === "self").forEach((k) => e.classList.add("fx-" + k));

        // SMIL inside a timed element starts when that element appears
        if (ANIM_TAGS.has(tag) && ctx.item) {
          const b = (c.getAttribute("begin") || "").trim();
          const m = /^(-?[\d.]+)\s*(ms|s|min)?$/.exec(b);
          if (!b || m) {
            const off = m ? +m[1] * (m[2] === "ms" ? 0.001 : m[2] === "min" ? 60 : 1) : 0;
            e.setAttribute("begin", "indefinite");
            ctx.item.anims.push({ el: e, off });
          }
        }

        const canWrap = !ctx.inDefs && !NO_WRAP.has(tag) && !/^(text|tspan|textPath)$/.test(to.localName);
        const draw = canWrap && c.hasAttribute("data-draw") && STROKED.has(tag) && !cls.includes("flow"); // flow has its own dashes
        const ownAt = c.hasAttribute("data-at") && Number.isFinite(parseFloat(c.getAttribute("data-at")));
        const kw = String(c.getAttribute("data-kw") || "").toLowerCase().split(/[,;|]/).map((k) => k.trim()).filter((k) => k.length > 2).slice(0, 4);
        if (draw) { e.setAttribute("pathLength", "1"); e.classList.add("fx-draw"); }

        let node = e;
        const motion = canWrap ? cls.filter((k) => FX_CLASSES[k] === "wrap") : [];
        if (motion.length) {
          node = el("g", { class: "fxw " + motion.map((k) => "fx-" + k).join(" ") });
          node.appendChild(e);
        }
        let item = null;
        if (canWrap && (ownAt || kw.length || draw)) {
          const at = ownAt ? atOf(c.getAttribute("data-at"), scene.start) : ctx.at;
          const w = el("g", { class: "rv" });
          w.appendChild(node);
          node = w;
          item = { kind: "n", el: w, at, kw, anims: [], fx: true, noFresh: !ownAt };
          items.push(item);
        }
        to.appendChild(node);
        walk(c, e, {
          depth: ctx.depth + 1, inDefs: ctx.inDefs || /^(defs|marker|clipPath|mask|symbol|linearGradient|radialGradient)$/.test(tag),
          at: item ? item.at : ctx.at, item: item || ctx.item,
        });
      }
    };
    if (src) walk(src, root, { depth: 0, inDefs: false, at: scene.start, item: null });

    if (!count) {
      const t = el("text", { x: W / 2, y: H / 2, class: "msg", "text-anchor": "middle" }, root);
      wrap(scene.title || "…", 36, 3).forEach((ln, i) => { const sp = el("tspan", { x: W / 2, dy: i ? 20 : 0 }, t); sp.textContent = ln; });
    }
    return items;
  }

  class Renderer {
    constructor(stage) {
      this.stage = stage;
      this.key = null;
      this.svg = null;
      this.items = [];
    }

    message(text) {
      if (this.key === "msg:" + text) return;
      this.key = "msg:" + text;
      const svg = this._newSvg();
      const t = el("text", { x: W / 2, y: H / 2, class: "msg", "text-anchor": "middle" }, svg);
      wrap(text, 40, 3).forEach((ln, i) => { const s = el("tspan", { x: W / 2, dy: i ? 20 : 0 }, t); s.textContent = ln; });
      this.items = [];
      this._swap(svg);
    }

    // start-up title card: big icon, wrapped title, small animated hint
    card(icon, title, hint) {
      const key = `card:${icon}:${title}:${hint}`;
      if (this.key === key) return;
      const sameCard = this.key && this.key.startsWith(`card:${icon}:${title}:`) && this.svg;
      this.key = key;
      if (sameCard) { const h = this.svg.querySelector(".hint"); if (h) h.textContent = hint; return; }
      const svg = this._newSvg();
      const g = el("g", { class: "n on" }, svg);
      el("circle", { cx: W / 2, cy: 92, r: 44, class: "disc card", style: "--c:#7aa2f7" }, g);
      el("circle", { cx: W / 2, cy: 92, r: 52, class: "spin" }, g);
      const ic = el("text", { x: W / 2, y: 93, class: "ico", "text-anchor": "middle", "dominant-baseline": "central", "font-size": 40 }, g);
      ic.textContent = icon;
      multiline(g, wrap(title, 34, 2), W / 2, 176, { class: "ctitle", "text-anchor": "middle" }, 22);
      const h = el("text", { x: W / 2, y: 238, class: "hint", "text-anchor": "middle" }, g);
      h.textContent = hint;
      this.items = [];
      this._swap(svg);
    }

    show(scene) {
      if (this.key === scene.key) return;
      this.key = scene.key;
      const svg = this._newSvg();
      if (scene.layout === "draw") {
        this.items = drawFree(scene, svg);
        this._swap(svg);
        return;
      }
      const g = el("g", {}, svg);
      const { pos, edges, deco } = layout(scene);
      if (deco) deco(g);
      this.items = [];

      if (scene.layout === "stat" && scene.stat) {
        const sg = el("g", { class: "n stat" }, g);
        const v = el("text", { x: W / 2, y: 92, class: "statv", "text-anchor": "middle" }, sg);
        v.textContent = scene.stat.value;
        multiline(sg, wrap(scene.stat.caption, 34, 2), W / 2, 128, { class: "statc", "text-anchor": "middle" }, 18);
        this.items.push({ kind: "n", el: sg, at: scene.stat.at ?? scene.start, kw: [] });
      }

      const eg = el("g", {}, g);
      const ng = el("g", {}, g);
      const byId = {};
      scene.nodes.forEach((nd, i) => {
        if (!pos[nd.id]) return;
        const color = scene.layout === "compare" ? COLORS[pos[nd.id].x > W / 2 ? 3 : 0] : COLORS[i % COLORS.length];
        const nel = drawNode(ng, nd, pos[nd.id], i, color);
        byId[nd.id] = nd;
        this.items.push({ kind: "n", el: nel, at: nd.at, kw: nd.kw || [], label: nd.label });
      });
      edges.forEach((e) => {
        const a = pos[e.from], b = pos[e.to];
        if (!a || !b) return;
        const geo = edgeGeom(a, b, e.curve);
        const ge = el("g", { class: "e" }, eg);
        el("path", { d: geo.d, class: "l", pathLength: 1 }, ge);
        const ah = el("path", { d: "M0,0 L-9,-5 L-9,5 Z", class: "ah", transform: `translate(${geo.end.x},${geo.end.y}) rotate(${(geo.ang * 180) / Math.PI})` }, ge);
        ah.style.transitionDelay = ".55s";
        if (e.label) {
          const t = el("text", { x: geo.mid.x, y: geo.mid.y - 9, class: "elbl", "text-anchor": "middle" }, ge);
          t.textContent = wrap(e.label, 16, 1)[0];
        }
        const at = e.at ?? Math.max(byId[e.from]?.at ?? 0, byId[e.to]?.at ?? 0) + 0.4;
        this.items.push({ kind: "e", el: ge, at });
      });
      this._swap(svg);
    }

    // t: playback time, live: lowercased words spoken around t
    tick(t, live) {
      let latest = null;
      for (const it of this.items) {
        const on = t >= it.at - 0.25;
        const was = it.el.classList.contains("on");
        it.el.classList.toggle("on", on);
        if (on && !was && it.anims) for (const a of it.anims) { try { a.el.beginElementAt(a.off); } catch {} }
        if (it.kind === "n" && on && !it.noFresh && (!latest || it.at >= latest.at)) latest = it;
      }
      for (const it of this.items) {
        if (it.kind !== "n") continue;
        const spoken = live && it.kw.some((k) => k && live.includes(k));
        const fresh = it === latest && t - it.at < (it.fx ? 3 : 5);
        it.el.classList.toggle("act", it.el.classList.contains("on") && (spoken || fresh));
      }
    }

    _newSvg() {
      const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "dia" });
      return svg;
    }
    _swap(svg) {
      const old = this.svg;
      this.svg = svg;
      svg.classList.add("enter");
      this.stage.appendChild(svg);
      requestAnimationFrame(() => requestAnimationFrame(() => svg.classList.remove("enter")));
      if (old) { old.classList.add("leave"); setTimeout(() => old.remove(), 450); }
    }
  }

  window.LV = window.LV || {};
  Object.assign(window.LV, { Renderer, LAYOUTS });
})();
