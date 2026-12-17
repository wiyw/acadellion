"use strict";

/* =========================================================
   ACADELLION - Acadec practice dive
   A static, GitHub-Pages-friendly game. No build step.
   Sections:
     1. Config & data
     2. Helpers
     3. Answer matching
     4. Audio
     5. Ocean scene (canvas)
     6. Question loading
     7. Game flow
     8. End screen
     9. Local history
    10. Class leaderboard (Google Apps Script)
    11. Init
   ========================================================= */

/* ------------------------------------------------------------------
   1. CONFIG & DATA
------------------------------------------------------------------ */

/**
 * Google Apps Script Web App URL for the class leaderboard.
 * Leave this empty ("") to run entirely offline/local-only.
 * Paste the URL printed when you deploy Code.gs as a Web App
 * (Execute as: Me / Who has access: Anyone). See README.md.
 */
const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycby-ox9NWbyQWLe0Luj3NTaxoa8FYaHwhPCL0B-e9ux9lXWUaR_VZCtHZYvTVplQWOFgmw/exec";

/**
 * Google Sheet question bank (optional). Deploy Questions.gs as a Web App
 * and paste its URL here to load every subject from your sheet instead of
 * the local questions/ folder. Leave empty ("") to use questions/manifest.json.
 * See README.md.
 */
const QUESTIONS_SHEET_URL = "";

const ROUNDS_PER_GAME = 7;
const SECONDS_PER_PROMPT = 25;
const METERS_PER_POINT = 10;
const MAX_DEPTH_METERS = 7000; // 700 points is a perfect dive
const MAX_SCORE = 700;

const MANIFEST_URL = "./questions/manifest.json";
const HISTORY_KEY = "acadellion.history.v1";
const SOUND_KEY = "acadellion.sound";

const TIERS = [
  { id: "one-in-an-acadellion", name: "One in an Acadellion", points: 100, color: "#ff5896", glyph: "★" },
  { id: "deep-cut", name: "Deep Cut", points: 85, color: "#c49aff", glyph: "✦" },
  { id: "rare", name: "Rare", points: 60, color: "#6af0bb", glyph: "◈" },
  { id: "schooler", name: "Schooler", points: 30, color: "#79cfdf", glyph: "≋" },
  { id: "too-clever", name: "Too Clever", points: 15, color: "#ffb16b", glyph: "¿" },
  { id: "plankton", name: "Plankton", points: 10, color: "#afbdcb", glyph: "·" },
];

const MISS_TIER = { id: "miss", name: "Miss / Time Out", points: 0, color: "#6d8296", glyph: "×" };

const TIER_BY_ID = new Map(TIERS.map((tier) => [tier.id, tier]));

const ZONES = [
  { max: 200, name: "Sunlight Zone", note: "0-200 m · light still reaches" },
  { max: 1000, name: "Twilight Zone", note: "200-1,000 m · the last dim glow" },
  { max: 4000, name: "Midnight Zone", note: "1,000-4,000 m · wholly dark" },
  { max: 6000, name: "Abyssal Zone", note: "4,000-6,000 m · near-freezing" },
  { max: MAX_DEPTH_METERS, name: "Hadal Zone", note: "6,000-7,000 m · trench country" },
];

/* ------------------------------------------------------------------
   2. HELPERS
------------------------------------------------------------------ */

const $ = (selector) => document.querySelector(selector);

const esc = (value) =>
  String(value).replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));

function shuffle(list) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function zoneFor(depth) {
  return (ZONES.find((zone) => depth <= zone.max) || ZONES[ZONES.length - 1]).name;
}

function formatNumber(value) {
  return Number(value).toLocaleString();
}

function formatDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function tierOf(answer) {
  return TIER_BY_ID.get(answer.tier) || TIER_BY_ID.get("plankton");
}

let toastTimer = null;
function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4200);
}

/* ------------------------------------------------------------------
   3. ANSWER MATCHING
   Normalisation is deliberately forgiving:
     - NFKC, lowercase, trim, collapse whitespace
     - "&" becomes "and"
     - apostrophes are removed ("ohara" === "O'Hara")
     - all other punctuation becomes a space
     - leading articles (a / an / the) are dropped
   Matching then tries, in order:
     1. exact normalised match against an answer or one of its aliases
     2. word-order-insensitive match ("crick watson")
     3. a single typo / transposition away (only when unambiguous)
------------------------------------------------------------------ */

function normalize(raw) {
  let text = String(raw).normalize("NFKC").toLowerCase().trim();
  text = text.replace(/&/g, " and ");
  text = text.replace(/['\u2019]/g, "");
  text = text.replace(/[^\p{L}\p{N}\s]/gu, " ");
  text = text.replace(/\s+/g, " ").trim();
  let previous;
  do {
    previous = text;
    text = text.replace(/^(a|an|the)\s+/, "");
  } while (text !== previous);
  return text;
}

function canonical(raw) {
  return normalize(raw).split(" ").sort().join(" ");
}

function isOneOff(a, b) {
  if (a === b) return true;
  const left = Array.from(a);
  const right = Array.from(b);
  if (Math.abs(left.length - right.length) > 1) return false;
  if (left.length === right.length) {
    const diffs = [];
    for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) diffs.push(i);
    if (diffs.length === 1) return true;
    return (
      diffs.length === 2 &&
      diffs[1] === diffs[0] + 1 &&
      left[diffs[0]] === right[diffs[1]] &&
      left[diffs[1]] === right[diffs[0]]
    );
  }
  const shorter = left.length < right.length ? left : right;
  const longer = left.length < right.length ? right : left;
  let i = 0;
  let j = 0;
  let missed = 0;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i++;
      j++;
    } else {
      missed++;
      j++;
      if (missed > 1) return false;
    }
  }
  return true;
}

function answerForms(answer) {
  return [answer.text, ...(answer.aliases || [])].map(normalize).filter(Boolean);
}

function bestOf(answers) {
  return answers.slice().sort((a, b) => tierOf(b).points - tierOf(a).points)[0];
}

/**
 * @returns {{answer: object, corrected: boolean}|null}
 */
function matchAnswer(input, answers) {
  const normalized = normalize(input);
  if (!normalized) return null;

  const exact = answers.filter((answer) => answerForms(answer).includes(normalized));
  if (exact.length) return { answer: bestOf(exact), corrected: false };

  const sorted = canonical(input);
  const reordered = answers.filter((answer) =>
    answerForms(answer).some((form) => form.split(" ").sort().join(" ") === sorted));
  if (reordered.length) return { answer: bestOf(reordered), corrected: false };

  const near = answers.filter((answer) => answerForms(answer).some((form) => isOneOff(normalized, form)));
  if (near.length === 1) return { answer: near[0], corrected: true };

  return null;
}

function nearMisses(input, answers) {
  const normalized = normalize(input);
  if (!normalized) return [];
  const seen = new Set();
  return answers
    .filter((answer) => answerForms(answer).some((form) => isOneOff(normalized, form)))
    .sort((a, b) => tierOf(b).points - tierOf(a).points)
    .filter((answer) => {
      const key = normalize(answer.text);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 3);
}

/* ------------------------------------------------------------------
   4. AUDIO - synthesized feedback, no asset files
------------------------------------------------------------------ */

const audio = (() => {
  let ctx = null;
  let enabled = true;
  try {
    const stored = localStorage.getItem(SOUND_KEY);
    if (stored === "off") enabled = false;
  } catch { /* storage may be unavailable */ }

  function ensure() {
    if (!ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      ctx = new Ctx();
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  }

  function tone(freq, duration = 0.16, delay = 0, type = "sine", volume = 0.06, endFreq = freq) {
    if (!enabled) return;
    try {
      const context = ensure();
      if (!context) return;
      const osc = context.createOscillator();
      const gain = context.createGain();
      const at = context.currentTime + delay;
      osc.type = type;
      osc.frequency.setValueAtTime(freq, at);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), at + duration);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.linearRampToValueAtTime(volume, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
      osc.connect(gain).connect(context.destination);
      osc.start(at);
      osc.stop(at + duration + 0.02);
    } catch { /* audio is never essential */ }
  }

  function chime(points) {
    const notes = [220, 330, 440, points >= 85 ? 880 : 550];
    notes.forEach((freq, i) => tone(freq, 0.4, i * 0.1, "triangle", 0.04));
  }

  function miss() {
    tone(120, 0.5, 0, "triangle", 0.05, 70);
  }

  function tick() {
    tone(650, 0.06, 0, "sine", 0.02);
  }

  function splash() {
    tone(320, 0.55, 0, "sine", 0.04, 65);
    tone(620, 0.4, 0.08, "triangle", 0.015, 110);
  }

  function ping() {
    tone(880, 0.5, 0, "sine", 0.04, 220);
  }

  function toggle() {
    enabled = !enabled;
    try { localStorage.setItem(SOUND_KEY, enabled ? "on" : "off"); } catch { /* ignore */ }
    if (enabled) tone(440);
    return enabled;
  }

  return { chime, miss, tick, splash, ping, toggle, isEnabled: () => enabled };
})();

/* ------------------------------------------------------------------
   5. OCEAN SCENE - pixel-art canvas background reacting to depth
------------------------------------------------------------------ */

const scene = (() => {
  const canvas = document.getElementById("ocean");
  const ctx = canvas.getContext("2d");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const view = { w: 0, h: 0, dpr: 1, time: 0, last: 0, depth: 0, target: 0, glow: 0 };
  let snow = [];
  let bubbles = [];
  let fish = [];
  let jellies = [];

  const FISH_COLORS = ["14, 80, 97", "19, 112, 122", "29, 138, 126", "38, 93, 125"];
  const JELLY_COLORS = ["60, 93, 138", "90, 74, 134", "47, 111, 118"];

  const rand = (min, max) => min + Math.random() * (max - min);

  function makeSnow(anywhere = false) {
    return {
      x: rand(0, view.w),
      y: anywhere ? rand(0, view.h) : -4,
      size: Math.random() < 0.2 ? 2 : 1,
      speed: rand(0.1, 0.45),
      alpha: rand(0.15, 0.6),
      phase: rand(0, Math.PI * 2),
    };
  }

  function makeBubble(anywhere = false) {
    return {
      x: rand(0, view.w),
      y: anywhere ? rand(0, view.h) : view.h + rand(2, 40),
      size: Math.random() < 0.3 ? 3 : 2,
      speed: rand(0.5, 1.4),
      phase: rand(0, Math.PI * 2),
    };
  }

  function makeFish(fromLeft) {
    return {
      x: fromLeft ? -80 : rand(0, view.w + 160),
      y: rand(view.h * 0.35, view.h * 0.92),
      dir: fromLeft ? 1 : -1,
      speed: rand(0.4, 1.1),
      size: Math.random() < 0.5 ? 3 : 4,
      color: FISH_COLORS[Math.floor(Math.random() * FISH_COLORS.length)],
      alpha: rand(0.25, 0.55),
      phase: rand(0, 10),
    };
  }

  function makeJelly(anywhere = false) {
    return {
      x: rand(0, view.w),
      y: anywhere ? rand(0, view.h) : -40,
      size: Math.random() < 0.5 ? 2 : 3,
      speed: rand(0.15, 0.5),
      color: JELLY_COLORS[Math.floor(Math.random() * JELLY_COLORS.length)],
    };
  }

  function seed() {
    const area = view.w * view.h;
    snow = Array.from({ length: Math.min(170, Math.round(area / 11000)) }, () => makeSnow(true));
    bubbles = Array.from({ length: Math.min(26, Math.round(area / 60000)) }, () => makeBubble(true));
    fish = Array.from({ length: Math.min(5, 2 + Math.round(view.w / 520)) }, () => makeFish(Math.random() < 0.5));
    jellies = Array.from({ length: Math.min(3, 1 + Math.round(view.w / 900)) }, () => makeJelly(true));
  }

  function resize() {
    view.dpr = Math.min(2, window.devicePixelRatio || 1);
    view.w = window.innerWidth;
    view.h = window.innerHeight;
    canvas.width = Math.round(view.w * view.dpr);
    canvas.height = Math.round(view.h * view.dpr);
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    seed();
  }

  function update(dtMs) {
    const seconds = dtMs / 1000;
    if (reducedMotion) {
      view.depth = view.target;
    } else {
      view.depth += (view.target - view.depth) * Math.min(1, seconds * 2.4);
      if (Math.abs(view.target - view.depth) < 0.5) view.depth = view.target;
    }
    view.glow = Math.max(0, view.glow - seconds * 0.8);

    for (const p of snow) {
      p.y += p.speed * seconds * 60;
      p.x += Math.sin(view.time * 0.0004 + p.phase) * 0.08;
      if (p.y > view.h + 4) Object.assign(p, makeSnow());
    }
    for (const b of bubbles) {
      b.y -= b.speed * seconds * 60;
      b.x += Math.sin(view.time * 0.002 + b.phase) * 0.3;
      if (b.y < -6) Object.assign(b, makeBubble());
    }
    for (const f of fish) {
      f.x += f.dir * f.speed * seconds * 60;
      if ((f.dir > 0 && f.x > view.w + 90) || (f.dir < 0 && f.x < -90)) Object.assign(f, makeFish(f.dir < 0));
    }
    for (const j of jellies) {
      j.y += j.speed * seconds * 15;
      if (j.y > view.h + 40) Object.assign(j, makeJelly());
    }
  }

  function drawLightRays(factor) {
    if (factor > 0.65) return;
    const alpha = (1 - factor) * 0.1;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 4; i++) {
      const x = ((i + 0.5) / 4) * view.w + Math.sin(view.time * 0.0002 + i) * 30;
      const grad = ctx.createLinearGradient(x, 0, x + 80, view.h * 0.7);
      grad.addColorStop(0, `rgba(140, 220, 235, ${alpha})`);
      grad.addColorStop(1, "rgba(140, 220, 235, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(x - 26, 0);
      ctx.lineTo(x + 26, 0);
      ctx.lineTo(x + 120, view.h * 0.75);
      ctx.lineTo(x + 30, view.h * 0.75);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawSurface() {
    if (view.depth > 900) return;
    const alpha = Math.max(0, 1 - view.depth / 700) * 0.2;
    if (alpha <= 0.01) return;
    const surfaceY = Math.max(42, view.h * 0.15);
    ctx.fillStyle = `rgba(170, 235, 240, ${alpha})`;
    for (let x = 0; x < view.w; x += 12) {
      const y = surfaceY + Math.sin(x * 0.02 + view.time * 0.001) * 4;
      ctx.fillRect(x, Math.round(y), 12, 2);
    }
  }

  function drawFish(f) {
    const s = f.size;
    const x = Math.round(f.x);
    const y = Math.round(f.y);
    const wag = Math.sin(view.time * 0.004 + f.phase) > 0 ? s : 0;
    ctx.fillStyle = `rgba(${f.color}, ${f.alpha})`;
    ctx.fillRect(x, y, s * 3, s * 2);
    ctx.fillRect(x + s, y - s, s, s);
    ctx.fillRect(x + (f.dir > 0 ? s * 3 : -s), y + s, s, s * 2);
    ctx.fillRect(x + (f.dir > 0 ? -s : s * 3), y + (wag ? 0 : s), s, s * 2);
  }

  function drawJelly(j) {
    const s = j.size;
    const x = Math.round(j.x);
    const y = Math.round(j.y);
    ctx.fillStyle = `rgba(${j.color}, 0.5)`;
    ctx.fillRect(x - s * 2, y, s * 5, s);
    ctx.fillRect(x - s, y - s, s * 3, s);
    for (let i = -2; i <= 2; i++) {
      const sway = Math.round(Math.sin(view.time * 0.001 + i) * 3);
      ctx.fillRect(x + i * s, y + s, 1, s * 3);
      ctx.fillRect(x + i * s + sway, y + s * 4, 1, s * 2);
    }
  }

  function draw() {
    const factor = clamp(view.depth / MAX_DEPTH_METERS, 0, 1);

    const water = ctx.createLinearGradient(0, 0, 0, view.h);
    water.addColorStop(0, `rgb(${Math.round(12 - 9 * factor)}, ${Math.round(80 - 62 * factor)}, ${Math.round(118 - 80 * factor)})`);
    water.addColorStop(1, `rgb(2, ${Math.round(26 - 18 * factor)}, ${Math.round(44 - 28 * factor)})`);
    ctx.fillStyle = water;
    ctx.fillRect(0, 0, view.w, view.h);

    drawLightRays(factor);
    drawSurface();

    ctx.fillStyle = "rgba(190, 232, 240, 0.6)";
    for (const p of snow) {
      ctx.globalAlpha = p.alpha * (0.45 + 0.55 * (1 - factor));
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
    ctx.globalAlpha = 1;

    jellies.forEach(drawJelly);
    fish.forEach(drawFish);

    ctx.strokeStyle = "rgba(180, 230, 240, 0.6)";
    ctx.globalAlpha = 0.45;
    for (const b of bubbles) ctx.strokeRect(Math.round(b.x), Math.round(b.y), b.size, b.size);
    ctx.globalAlpha = 1;

    if (view.glow > 0.01) {
      const glowGrad = ctx.createRadialGradient(
        view.w / 2, view.h * 0.3, 10,
        view.w / 2, view.h * 0.3, Math.max(view.w, view.h) * 0.7
      );
      glowGrad.addColorStop(0, `rgba(106, 240, 187, ${0.22 * view.glow})`);
      glowGrad.addColorStop(1, "rgba(106, 240, 187, 0)");
      ctx.fillStyle = glowGrad;
      ctx.fillRect(0, 0, view.w, view.h);
    }

    const vignette = ctx.createRadialGradient(
      view.w / 2, view.h / 2, Math.min(view.w, view.h) * 0.35,
      view.w / 2, view.h / 2, Math.max(view.w, view.h) * 0.75
    );
    vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
    vignette.addColorStop(1, "rgba(0, 0, 0, 0.5)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, view.w, view.h);
  }

  function frame(timestamp) {
    const dt = Math.min(50, timestamp - view.last || 16);
    view.last = timestamp;
    if (!reducedMotion) view.time += dt;
    update(dt);
    draw();
    requestAnimationFrame(frame);
  }

  return {
    start() {
      resize();
      window.addEventListener("resize", resize);
      requestAnimationFrame(frame);
    },
    setDepth(meters) {
      view.target = clamp(meters, 0, MAX_DEPTH_METERS);
    },
    pulse() {
      view.glow = 1;
      for (const b of bubbles) b.y += rand(0, 40);
    },
  };
})();

/* ------------------------------------------------------------------
   6. QUESTION LOADING
   questions/manifest.json lists the subjects. Each subject file is
   { "subject": "Science", "prompts": [ { prompt, answers: [
     { text, aliases: [], tier } ] } ] }.
   If QUESTIONS_SHEET_URL is set, the whole bank is read from that
   Google Apps Script endpoint instead (Questions.gs), one JSON reply
   shaped { "subjects": [ { "id", "name", "prompts": [...] } ] }.
   "Mixed Super Quiz" is built in: one random prompt from each
   subject file, no separate JSON needed.
------------------------------------------------------------------ */

let manifestSubjects = [];
const subjectFileCache = new Map();

async function loadManifest() {
  const response = await fetch(MANIFEST_URL, { cache: "no-store" });
  if (!response.ok) throw new Error(`questions/manifest.json (HTTP ${response.status})`);
  const data = await response.json();
  const subjects = Array.isArray(data) ? data : data.subjects;
  return (Array.isArray(subjects) ? subjects : []).filter((s) => s && s.id && s.name);
}

async function loadQuestionSheet() {
  const response = await fetch(QUESTIONS_SHEET_URL, { cache: "no-store" });
  if (!response.ok) throw new Error(`Google Sheet question bank (HTTP ${response.status})`);
  const data = await response.json();
  if (data && data.ok === false) throw new Error(data.error || "The sheet rejected the request");
  const rawSubjects = Array.isArray(data) ? data : data.subjects;
  const subjects = [];
  for (const raw of Array.isArray(rawSubjects) ? rawSubjects : []) {
    if (!raw || !raw.name) continue;
    const name = String(raw.name).trim();
    const prompts = (Array.isArray(raw.prompts) ? raw.prompts : [])
      .map((prompt) => normalizePrompt(prompt, name))
      .filter(Boolean);
    if (!prompts.length) continue;
    const id = String(raw.id || name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    subjects.push({
      id: id || `sheet-subject-${subjects.length + 1}`,
      name,
      section: typeof raw.section === "string" && raw.section.trim() ? raw.section.trim() : "",
      blurb: typeof raw.blurb === "string" && raw.blurb.trim() ? raw.blurb.trim() : "Loaded from your Google Sheet.",
      prompts,
    });
  }
  if (subjects.length) {
    subjects.push({
      id: "mixed",
      name: "Mixed Super Quiz",
      mixed: true,
      blurb: "Seven prompts, one from each subject - the Acadec Super Quiz experience.",
    });
  }
  return subjects;
}

function normalizePrompt(raw, fallbackSubject) {
  if (!raw || typeof raw.prompt !== "string" || !Array.isArray(raw.answers)) return null;
  const answers = raw.answers
    .map((answer) => ({
      text: String((answer && answer.text) || "").trim(),
      aliases: Array.isArray(answer && answer.aliases) ? answer.aliases.map(String) : [],
      tier: String((answer && answer.tier) || ""),
    }))
    .filter((answer) => answer.text && TIER_BY_ID.has(answer.tier));
  if (!answers.length) return null;
  return {
    prompt: raw.prompt.trim(),
    subject: typeof raw.subject === "string" && raw.subject.trim() ? raw.subject.trim() : fallbackSubject,
    answers,
  };
}

function loadSubjectFile(subject) {
  if (Array.isArray(subject.prompts)) {
    return Promise.resolve({ subject: subject.name, prompts: subject.prompts });
  }
  if (!subject.file) return Promise.reject(new Error(`No question file for ${subject.name}`));
  if (!subjectFileCache.has(subject.file)) {
    const promise = (async () => {
      const response = await fetch(subject.file, { cache: "no-store" });
      if (!response.ok) throw new Error(`${subject.file} (HTTP ${response.status})`);
      const data = await response.json();
      const rawPrompts = Array.isArray(data) ? data : (data && data.prompts) || [];
      const fileSubject = (!Array.isArray(data) && data.subject) || subject.name;
      const prompts = rawPrompts
        .map((raw) => normalizePrompt(raw, fileSubject))
        .filter(Boolean);
      return { subject: fileSubject, prompts };
    })();
    subjectFileCache.set(subject.file, promise);
  }
  return subjectFileCache.get(subject.file);
}

function fillTo(list, length, pool) {
  const out = list.slice();
  let i = 0;
  while (out.length < length && pool.length) {
    out.push(pool[i % pool.length]);
    i++;
  }
  return out;
}

async function buildRound(subject) {
  const subjectEntries = manifestSubjects.filter((s) => !s.mixed);

  if (subject.mixed) {
    const loaded = await Promise.allSettled(subjectEntries.map((entry) => loadSubjectFile(entry)));
    const bySection = new Map();
    loaded.forEach((result, i) => {
      if (result.status !== "fulfilled" || !result.value.prompts.length) return;
      const section = subjectEntries[i].section || subjectEntries[i].name;
      if (!bySection.has(section)) bySection.set(section, []);
      bySection.get(section).push(...result.value.prompts);
    });
    if (!bySection.size) throw new Error("no section has prompts yet");

    const picks = [];
    for (const prompts of shuffle([...bySection.values()])) {
      picks.push(prompts[Math.floor(Math.random() * prompts.length)]);
    }
    const allPrompts = [...bySection.values()].flat();
    const rest = shuffle(allPrompts.filter((prompt) => !picks.includes(prompt)));
    const pool = picks.concat(rest);
    return fillTo(pool.slice(0, ROUNDS_PER_GAME), ROUNDS_PER_GAME, pool);
  }

  const file = await loadSubjectFile(subject);
  if (!file.prompts.length) throw new Error(`no prompts in ${subject.name} yet`);
  const pool = shuffle(file.prompts);
  return fillTo(pool.slice(0, ROUNDS_PER_GAME), ROUNDS_PER_GAME, pool);
}

/* ------------------------------------------------------------------
   7. GAME FLOW
------------------------------------------------------------------ */

const state = {
  screen: "home",
  subjectId: null,
  subjectName: "",
  sectionName: "",
  prompts: [],
  index: 0,
  total: 0,
  results: [],
  phase: "idle", // idle | answering | feedback | done
  deadline: 0,
  timer: null,
  lastTickSecond: null,
};

const els = {
  screens: {
    home: $("#screen-home"),
    play: $("#screen-play"),
    end: $("#screen-end"),
  },
  subjectSelect: $("#subjectSelect"),
  subjectBlurb: $("#subjectBlurb"),
  startBtn: $("#startBtn"),
  soundBtn: $("#soundBtn"),
  hudDepth: $("#hudDepth"),
  hudZone: $("#hudZone"),
  hudRound: $("#hudRound"),
  hudScore: $("#hudScore"),
  roundBlocks: $("#roundBlocks"),
  depthFill: $("#depthFill"),
  depthMarker: $("#depthMarker"),
  promptEyebrow: $("#promptEyebrow"),
  promptText: $("#promptText"),
  clock: $("#clock"),
  timeBar: $("#timeBar"),
  answerForm: $("#answerForm"),
  guess: $("#guess"),
  answerNote: $("#answerNote"),
  suggestionChips: $("#suggestionChips"),
  skipBtn: $("#skipBtn"),
  feedback: $("#feedback"),
  feedbackBadge: $("#feedbackBadge"),
  feedbackGlyph: $("#feedbackGlyph"),
  feedbackTier: $("#feedbackTier"),
  feedbackPoints: $("#feedbackPoints"),
  feedbackLine: $("#feedbackLine"),
  feedbackReveal: $("#feedbackReveal"),
  nextBtn: $("#nextBtn"),
  endSubject: $("#endSubject"),
  endDepth: $("#endDepth"),
  endZone: $("#endZone"),
  endSummary: $("#endSummary"),
  tierBreakdown: $("#tierBreakdown"),
  reviewBody: $("#reviewBody"),
  personalBest: $("#personalBest"),
  historyList: $("#historyList"),
  playerName: $("#playerName"),
  submitScoreBtn: $("#submitScoreBtn"),
  leaderboardFilter: $("#leaderboardFilter"),
  leaderboardList: $("#leaderboardList"),
  leaderboardStatus: $("#leaderboardStatus"),
  leaderboardSetup: $("#leaderboardSetup"),
  leaderboardUnlinked: $("#leaderboardUnlinked"),
};

function showScreen(name) {
  state.screen = name;
  document.body.dataset.screen = name;
  for (const [key, section] of Object.entries(els.screens)) section.hidden = key !== name;
  window.scrollTo({ top: 0, behavior: "auto" });
}

function selectedSubject() {
  return manifestSubjects.find((subject) => subject.id === els.subjectSelect.value) || null;
}

function populateSubjectSelect() {
  const groups = new Map();
  const ungrouped = [];
  let mixed = null;
  for (const subject of manifestSubjects) {
    if (subject.mixed) {
      mixed = subject;
    } else if (subject.section) {
      if (!groups.has(subject.section)) groups.set(subject.section, []);
      groups.get(subject.section).push(subject);
    } else {
      ungrouped.push(subject);
    }
  }
  const option = (subject) => `<option value="${esc(subject.id)}">${esc(subject.name)}</option>`;
  let html = ungrouped.map(option).join("");
  for (const [section, subjects] of groups) {
    html += `<optgroup label="${esc(section)}">${subjects.map(option).join("")}</optgroup>`;
  }
  if (mixed) html += option(mixed);
  els.subjectSelect.innerHTML = html;
  els.subjectSelect.disabled = !manifestSubjects.length;
  els.startBtn.disabled = !manifestSubjects.length;
  updateSubjectBlurb();
}

function updateSubjectBlurb() {
  const subject = selectedSubject();
  els.subjectBlurb.textContent = subject
    ? (subject.blurb || `Seven prompts drawn from ${subject.name}.`)
    : "";
}

async function startGame() {
  const subject = selectedSubject();
  if (!subject) return;
  els.startBtn.disabled = true;
  els.startBtn.textContent = "DIVING…";
  try {
    const prompts = await buildRound(subject);
    state.subjectId = subject.id;
    state.subjectName = subject.section ? `${subject.section} - ${subject.name}` : subject.name;
    state.sectionName = subject.section || subject.name;
    state.prompts = prompts;
    state.index = 0;
    state.total = 0;
    state.results = [];
    state.phase = "idle";
    scene.setDepth(0);
    showScreen("play");
    audio.splash();
    renderRound();
  } catch (error) {
    toast(`Couldn't load questions: ${error.message}`);
  } finally {
    els.startBtn.disabled = false;
    els.startBtn.textContent = "▼ BEGIN DESCENT ▼";
  }
}

function currentPrompt() {
  return state.prompts[state.index];
}

function updateHud() {
  const depth = state.total * METERS_PER_POINT;
  els.hudDepth.textContent = `${formatNumber(depth)} m`;
  els.hudZone.textContent = depth === 0 ? "Surface" : zoneFor(depth);
  els.hudScore.textContent = formatNumber(state.total);
  els.hudRound.textContent = `PROMPT ${Math.min(state.index + 1, state.prompts.length)} OF ${state.prompts.length}`;
  els.roundBlocks.innerHTML = state.prompts
    .map((_, i) => `<i class="${i < state.index ? "done" : i === state.index ? "active" : ""}"></i>`)
    .join("");
  els.depthFill.style.width = `${clamp((depth / MAX_DEPTH_METERS) * 100, 0, 100)}%`;
  els.depthMarker.style.left = `${clamp((depth / MAX_DEPTH_METERS) * 100, 0, 100)}%`;
}

function renderRound() {
  const question = currentPrompt();
  if (!question) return endGame();
  state.phase = "answering";
  updateHud();
  els.promptEyebrow.textContent = `PROMPT ${state.index + 1} OF ${state.prompts.length} · ${question.subject.toUpperCase()}`;
  els.promptText.textContent = question.prompt;
  els.guess.value = "";
  els.guess.disabled = false;
  els.guess.removeAttribute("aria-invalid");
  els.answerNote.textContent = "";
  els.answerNote.classList.remove("error");
  els.suggestionChips.hidden = true;
  els.suggestionChips.innerHTML = "";
  els.feedback.hidden = true;
  els.answerForm.hidden = false;
  els.skipBtn.disabled = false;
  els.clock.textContent = SECONDS_PER_PROMPT;
  els.clock.classList.remove("urgent");
  els.timeBar.style.width = "100%";
  startTimer();
  els.guess.focus({ preventScroll: true });
}

function startTimer() {
  stopTimer();
  state.deadline = performance.now() + SECONDS_PER_PROMPT * 1000;
  state.lastTickSecond = null;
  state.timer = setInterval(tickTimer, 100);
  tickTimer();
}

function stopTimer() {
  if (state.timer) clearInterval(state.timer);
  state.timer = null;
}

function tickTimer() {
  if (state.phase !== "answering") return;
  const msLeft = state.deadline - performance.now();
  const secondsLeft = Math.max(0, Math.ceil(msLeft / 1000));
  els.clock.textContent = secondsLeft;
  els.clock.classList.toggle("urgent", secondsLeft <= 5);
  els.timeBar.style.width = `${clamp(msLeft / (SECONDS_PER_PROMPT * 10), 0, 100)}%`;
  if (secondsLeft <= 5 && secondsLeft > 0 && secondsLeft !== state.lastTickSecond) {
    state.lastTickSecond = secondsLeft;
    audio.tick();
  }
  if (msLeft <= 0) resolveRound(null, els.guess.value.trim(), "Time ran out");
}

function handleSubmit(event) {
  event.preventDefault();
  if (state.phase !== "answering") return;
  const raw = els.guess.value.trim();
  if (!raw) {
    els.guess.focus();
    return;
  }
  if (performance.now() >= state.deadline) return resolveRound(null, raw, "Time ran out");
  const match = matchAnswer(raw, currentPrompt().answers);
  if (!match) return showNoMatch(raw);
  resolveRound(match.answer, raw, null, match.corrected);
}

function showNoMatch(raw) {
  els.guess.setAttribute("aria-invalid", "true");
  els.guess.classList.remove("shake");
  void els.guess.offsetWidth;
  els.guess.classList.add("shake");
  els.guess.focus();
  els.guess.select();
  audio.miss();
  els.answerNote.textContent = `“${raw}” isn't in this prompt's answer pool. Try again while the clock runs.`;
  els.answerNote.classList.add("error");

  const suggestions = nearMisses(raw, currentPrompt().answers);
  if (suggestions.length) {
    els.suggestionChips.hidden = false;
    els.suggestionChips.innerHTML =
      `<span class="muted small">Close one:</span>` +
      suggestions
        .map((answer) => `<button type="button" data-suggest="${esc(answer.text)}">${esc(answer.text)}</button>`)
        .join("");
    els.suggestionChips.querySelectorAll("[data-suggest]").forEach((button) => {
      button.addEventListener("click", () => {
        els.guess.value = button.dataset.suggest;
        els.guess.focus();
        els.suggestionChips.hidden = true;
      });
    });
  }
}

function resolveRound(answer, raw, reason, corrected = false) {
  if (state.phase !== "answering") return;
  stopTimer();
  state.phase = "feedback";

  const tier = answer ? tierOf(answer) : MISS_TIER;
  state.total += tier.points;
  const depth = state.total * METERS_PER_POINT;
  state.results.push({
    prompt: currentPrompt(),
    raw: raw || "",
    answer: answer ? answer.text : null,
    tierId: tier.id,
    tierName: tier.name,
    points: tier.points,
    corrected,
    reason: reason || null,
  });

  scene.setDepth(depth);
  if (tier.points > 0) {
    scene.pulse();
    audio.chime(tier.points);
  } else {
    audio.miss();
  }
  updateHud();
  renderFeedback(tier, answer, raw, corrected, reason);
}

function topAnswersFor(question, limit = 3) {
  const ranked = question.answers.slice().sort((a, b) => tierOf(b).points - tierOf(a).points);
  const top = ranked.filter((answer) => ["one-in-an-acadellion", "deep-cut"].includes(answer.tier));
  return (top.length ? top : ranked.slice(0, 1)).slice(0, limit);
}

function renderFeedback(tier, answer, raw, corrected, reason) {
  els.answerForm.hidden = true;
  els.feedback.hidden = false;
  els.feedback.style.setProperty("--tier", tier.color);
  els.feedbackGlyph.textContent = tier.glyph;
  els.feedbackTier.textContent = tier.name;
  els.feedbackPoints.textContent =
    tier.points > 0
      ? `+${tier.points} pts · sink ${formatNumber(tier.points * METERS_PER_POINT)} m`
      : "0 pts · no descent this round";

  if (answer) {
    const note = corrected ? " (one typo corrected)" : "";
    els.feedbackLine.innerHTML =
      `You typed <span class="quote">“${esc(raw)}”</span>${note} · accepted as <span class="quote">“${esc(answer.text)}”</span>.`;
  } else {
    els.feedbackLine.textContent = reason === "Skipped"
      ? "Skipped. Another prompt waits below."
      : reason === "Time ran out"
        ? "Time ran out. The current pulls you back a little."
        : "No accepted answer this round.";
  }

  const top = topAnswersFor(currentPrompt());
  els.feedbackReveal.innerHTML =
    `<strong>Worth remembering:</strong><ul>` +
    top
      .map((item) => {
        const t = tierOf(item);
        return `<li><span class="tier-tag" style="--tier:${t.color}">${esc(t.name)} · ${t.points} pts</span> ${esc(item.text)}</li>`;
      })
      .join("") +
    `</ul>`;

  els.nextBtn.textContent = state.index + 1 >= state.prompts.length ? "▲ SURFACE & REVIEW" : "DESCEND ▼";
  els.nextBtn.focus({ preventScroll: true });
}

function nextRound() {
  state.index++;
  if (state.index >= state.prompts.length) endGame();
  else renderRound();
}

function endGame() {
  stopTimer();
  state.phase = "done";
  scene.setDepth(0);
  audio.ping();
  saveRunToHistory();
  renderEnd();
  showScreen("end");
}

/* ------------------------------------------------------------------
   8. END SCREEN - summary, study review, leaderboard, history
------------------------------------------------------------------ */

function animateNumber(element, from, to, duration = 1100) {
  const start = performance.now();
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) {
    element.textContent = formatNumber(to);
    return;
  }
  function step(now) {
    const progress = clamp((now - start) / duration, 0, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    element.textContent = formatNumber(Math.round(from + (to - from) * eased));
    if (progress < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

function renderEnd() {
  const depth = state.total * METERS_PER_POINT;
  const accepted = state.results.filter((result) => result.answer).length;

  els.endSubject.textContent = `${state.subjectName.toUpperCase()} · DIVE COMPLETE`;
  animateNumber(els.endDepth, 0, depth);
  els.endZone.textContent = depth === 0 ? "Surface" : zoneFor(depth);
  els.endSummary.textContent =
    `${formatNumber(state.total)} / ${MAX_SCORE} points · ${accepted} / ${state.results.length} prompts accepted`;

  const counts = new Map();
  for (const result of state.results) counts.set(result.tierId, (counts.get(result.tierId) || 0) + 1);
  els.tierBreakdown.innerHTML = [...TIERS, MISS_TIER]
    .filter((tier) => counts.get(tier.id))
    .map((tier) => `<span class="tier-chip" style="--tier:${tier.color}">${tier.glyph} ${esc(tier.name)} ×${counts.get(tier.id)}</span>`)
    .join("");

  renderStudyReview();
  renderHistory();
  setupLeaderboard();
}

function renderStudyReview() {
  els.reviewBody.innerHTML = state.results
    .map((result, i) => {
      const tier = TIER_BY_ID.get(result.tierId) || MISS_TIER;
      const top = topAnswersFor(result.prompt);
      const typed = result.raw
        ? `“${esc(result.raw)}”`
        : "<span class='muted'>-</span>";
      return `
        <tr>
          <td class="num">${i + 1}</td>
          <td>${esc(result.prompt.prompt)}</td>
          <td>
            <div class="your-answer">
              ${typed}
              <span class="tier-tag" style="--tier:${tier.color}">${esc(tier.name)} · ${result.points} pts</span>
            </div>
            ${result.corrected ? `<div class="muted small">typo corrected</div>` : ""}
          </td>
          <td>
            <ul class="top-answers">
              ${top.map((answer) => {
                const t = tierOf(answer);
                return `<li style="--tier:${t.color}"><span class="tier-dot"></span>${esc(answer.text)}<span class="tier-label">${esc(t.name)}</span></li>`;
              }).join("")}
            </ul>
          </td>
        </tr>`;
    })
    .join("");
}

/* ------------------------------------------------------------------
   9. LOCAL HISTORY - always on, even without the Google Sheet
------------------------------------------------------------------ */

function readHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeHistory(list) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 50)));
  } catch { /* private mode: history just won't persist */ }
}

function saveRunToHistory() {
  const list = readHistory();
  list.unshift({
    date: new Date().toISOString(),
    subject: state.subjectName,
    score: state.total,
    depth: state.total * METERS_PER_POINT,
  });
  writeHistory(list);
}

function renderHistory() {
  const history = readHistory();
  if (!history.length) {
    els.personalBest.textContent = "No runs yet - this dive is your first.";
    els.historyList.innerHTML = "";
    return;
  }
  const best = history.reduce((top, run) => (run.score > top.score ? run : top), history[0]);
  els.personalBest.textContent =
    `Personal best: ${formatNumber(best.score)} pts · ${formatNumber(best.score * METERS_PER_POINT)} m · ${best.subject} (${formatDate(best.date)})`;
  els.historyList.innerHTML = history
    .slice(0, 8)
    .map((run) => `
      <li>
        <span class="when">${esc(formatDate(run.date))}</span>
        <span class="subj">${esc(run.subject)}</span>
        <span class="pts">${formatNumber(run.score)} pts</span>
      </li>`)
    .join("");
}

/* ------------------------------------------------------------------
   10. CLASS LEADERBOARD - Google Apps Script backend
   POST { name, subject, score } and GET the score list.
   We deliberately send the POST body as a plain string so the
   browser uses Content-Type text/plain; that keeps it a "simple"
   request and avoids a CORS preflight with Apps Script.
------------------------------------------------------------------ */

let leaderboardRows = [];

function setupLeaderboard() {
  const linked = Boolean(APPS_SCRIPT_URL);
  els.leaderboardSetup.hidden = !linked;
  els.leaderboardUnlinked.hidden = linked;
  els.leaderboardStatus.textContent = "";
  els.playerName.value = "";
  if (!linked) {
    leaderboardRows = [];
    els.leaderboardList.innerHTML = "";
    return;
  }
  els.leaderboardFilter.value = "";
  refreshLeaderboard();
}

async function refreshLeaderboard() {
  if (!APPS_SCRIPT_URL) return;
  els.leaderboardStatus.textContent = "Loading the class leaderboard…";
  try {
    const response = await fetch(APPS_SCRIPT_URL, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const rows = Array.isArray(data) ? data : Array.isArray(data.scores) ? data.scores : [];
    leaderboardRows = rows
      .map((row) => ({
        name: String((row && row.name) || "").trim(),
        subject: String((row && row.subject) || "").trim(),
        score: Number(row && row.score) || 0,
        timestamp: String((row && row.timestamp) || ""),
      }))
      .filter((row) => row.name);
    renderLeaderboard();
    els.leaderboardStatus.textContent = leaderboardRows.length ? "" : "No scores in the sheet yet - be the first.";
  } catch (error) {
    leaderboardRows = [];
    els.leaderboardList.innerHTML = "";
    els.leaderboardStatus.textContent =
      `Couldn't reach the leaderboard (${error.message}). Check APPS_SCRIPT_URL and that the Web App is deployed to "Anyone".`;
  }
}

function renderLeaderboard() {
  const filter = els.leaderboardFilter.value;
  const rows = leaderboardRows
    .filter((row) => !filter || row.subject === filter)
    .sort((a, b) => b.score - a.score)
    .slice(0, 15);
  els.leaderboardList.innerHTML = rows
    .map((row, i) => `
      <li>
        <span class="rank">${i + 1}.</span>
        <span class="who">${esc(row.name)}</span>
        <span class="subj">${esc(row.subject)}</span>
        <span class="pts">${formatNumber(row.score)}</span>
      </li>`)
    .join("");
}

async function submitScore(event) {
  event.preventDefault();
  if (!APPS_SCRIPT_URL) return;
  const name = els.playerName.value.trim();
  if (!name) {
    els.playerName.focus();
    return;
  }
  els.submitScoreBtn.disabled = true;
  els.leaderboardStatus.textContent = "Submitting score…";
  try {
    const response = await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      // No Content-Type header on purpose: the body goes as text/plain,
      // which Google Apps Script accepts without a CORS preflight.
      body: JSON.stringify({ name, subject: state.sectionName, score: state.total }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json().catch(() => ({}));
    if (data && data.ok === false) throw new Error(data.error || "The sheet rejected the score.");
    els.leaderboardStatus.textContent = `Score submitted for ${name}.`;
    els.playerName.value = "";
    await refreshLeaderboard();
  } catch (error) {
    els.leaderboardStatus.textContent = `Couldn't submit the score (${error.message}). Try again in a moment.`;
  } finally {
    els.submitScoreBtn.disabled = false;
  }
}

/* ------------------------------------------------------------------
   11. INIT
------------------------------------------------------------------ */

function renderTierLegend() {
  $("#tierList").innerHTML = TIERS
    .map((tier) => `
      <li style="--tier:${tier.color}">
        <span class="tier-swatch" aria-hidden="true"></span>
        <span class="tier-name">${esc(tier.name)}</span>
        <span class="tier-points">${tier.points} pts · ${tier.points * METERS_PER_POINT} m</span>
      </li>`)
    .join("");
}

function renderZoneList() {
  $("#zoneList").innerHTML = ZONES
    .map((zone) => `
      <li>
        <span>${esc(zone.name)}</span>
        <span class="zone-range">${esc(zone.note)}</span>
      </li>`)
    .join("");
}

function populateLeaderboardFilter() {
  const sections = [...new Set(manifestSubjects.map((subject) => subject.section || subject.name))];
  els.leaderboardFilter.innerHTML =
    `<option value="">All Subjects</option>` +
    sections.map((section) => `<option value="${esc(section)}">${esc(section)}</option>`).join("");
}

function syncSoundButton() {
  const on = audio.isEnabled();
  els.soundBtn.textContent = on ? "♫ SOUND ON" : "♫ SOUND OFF";
  els.soundBtn.setAttribute("aria-pressed", String(on));
}

function bindEvents() {
  els.startBtn.addEventListener("click", startGame);
  els.subjectSelect.addEventListener("change", updateSubjectBlurb);
  els.answerForm.addEventListener("submit", handleSubmit);
  els.skipBtn.addEventListener("click", () => {
    if (state.phase === "answering") resolveRound(null, "", "Skipped");
  });
  els.nextBtn.addEventListener("click", nextRound);

  els.soundBtn.addEventListener("click", () => {
    audio.toggle();
    syncSoundButton();
  });

  $("#homeBtn").addEventListener("click", () => {
    if (state.screen === "play" && state.phase !== "done") {
      if (!window.confirm("Leave this dive? Your current run will end.")) return;
      stopTimer();
      state.phase = "idle";
    }
    scene.setDepth(0);
    showScreen("home");
  });

  $("#playAgainBtn").addEventListener("click", startGame);
  $("#switchSubjectBtn").addEventListener("click", () => {
    scene.setDepth(0);
    showScreen("home");
    els.subjectSelect.focus();
  });
  $("#backHomeBtn").addEventListener("click", () => {
    scene.setDepth(0);
    showScreen("home");
  });

  $("#scoreForm").addEventListener("submit", submitScore);
  els.leaderboardFilter.addEventListener("change", renderLeaderboard);
  $("#refreshBoardBtn").addEventListener("click", refreshLeaderboard);
}

async function init() {
  renderTierLegend();
  renderZoneList();
  bindEvents();
  syncSoundButton();
  scene.start();

  try {
    manifestSubjects = QUESTIONS_SHEET_URL ? await loadQuestionSheet() : await loadManifest();
    if (!manifestSubjects.length) {
      els.subjectSelect.innerHTML = `<option>No subjects yet</option>`;
      els.subjectBlurb.textContent =
        "Add question files to questions/ and list them in questions/manifest.json, or link a Google Sheet with Questions.gs (see README.md).";
      return;
    }
    populateSubjectSelect();
    populateLeaderboardFilter();
  } catch (error) {
    els.subjectSelect.innerHTML = `<option>Questions unavailable</option>`;
    els.subjectBlurb.textContent =
      "Couldn't load the question bank. Serve this folder over HTTP (not file://) and check questions/manifest.json or QUESTIONS_SHEET_URL. See README.md.";
    toast(`Couldn't load the question bank: ${error.message}`);
  }
}

init();
