// content.js - runs on tiktok.com.
// This is the part that actually behaves like a human: it watches the active
// video for a natural amount of time, occasionally likes (respecting the
// schedule set by the background worker), checks that the feed is US / English,
// and scrolls to the next video with randomized, human-ish timing.

(() => {
  "use strict";

  const STORAGE_KEY = "warmup";

  // ---- Tunables -----------------------------------------------------------
  const CFG = {
    // After a video reaches its end, wait this long before scrolling on.
    postEndDelayMs: [1000, 3000], // "1-3 seconds after the video ends"
    // Alternative strategy: just watch for a random slice of time.
    randomWatchMs: [7000, 42000],
    // Probability of using the "wait until it ends" strategy vs random watch.
    waitForEndProbability: 0.55,
    // Never sit on a single video longer than this (some clips are long).
    maxWatchMs: 70000,
    // Small human pause between deciding to scroll and the next loop starting.
    interVideoPauseMs: [400, 1800],
    // When we like, watch at least this much of the clip first (feels human).
    preLikeWatchMs: [4000, 12000],
    // Non-target clips (no selected hashtag): quick 2-5s glance, biased low.
    briefWatchMs: [2000, 5000],
    // Off-topic clips (AI says no, or a topic filter set and nothing matched):
    // skip fast, ~1-2s, no lingering.
    offTopicSkipMs: [900, 2200],
    // After a target-hashtag clip finishes, wait this long before scrolling.
    targetPostEndDelayMs: [1000, 10000],
    // Non-English clips: 1-2s glance then skip (a strong "disinterest" signal
    // on its own), while also attempting "Not interested".
    rejectWatchMs: [1000, 2000],
    // How close to the scheduled like time we consider "due" (ms).
    likeGraceMs: 4 * 60 * 1000,
    // Occasionally (rarely) scroll back up one, like a real person.
    scrollBackProbability: 0.04
  };

  // ---- Small utilities ----------------------------------------------------
  // rnd returns a continuous (fractional-millisecond) value, so every delay is
  // a different odd number - never a round, robotic figure.
  const rnd = (min, max) => min + Math.random() * (max - min);
  const rndInt = (min, max) => Math.floor(rnd(min, max + 1));
  const pick = (range) => rnd(range[0], range[1]);
  // Biased toward the low end (power > 1 => closer to min more often).
  const pickLow = (range, power) =>
    range[0] + (range[1] - range[0]) * Math.pow(Math.random(), power || 1.8);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  let running = false;      // is our loop currently executing
  let stopRequested = false;

  // Callback-wrapped storage so this works on Kiwi's older Chromium too, where
  // chrome.storage.local doesn't reliably return promises.
  function storageGet(key) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(key, (data) => {
          void chrome.runtime.lastError;
          resolve(data || {});
        });
      } catch (e) { resolve({}); }
    });
  }

  function storageSet(obj) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.set(obj, () => {
          void chrome.runtime.lastError;
          resolve();
        });
      } catch (e) { resolve(); }
    });
  }

  async function getState() {
    const data = await storageGet(STORAGE_KEY);
    return data[STORAGE_KEY] || null;
  }

  async function patchState(patch) {
    const data = await storageGet(STORAGE_KEY);
    const cur = data[STORAGE_KEY] || {};
    const next = { ...cur, ...patch, lastUpdate: Date.now() };
    await storageSet({ [STORAGE_KEY]: next });
    return next;
  }

  async function setStatus(status, extra) {
    await patchState({ status, ...(extra || {}) });
  }

  // User settings (persisted separately from the live session state).
  const SETTINGS_KEY = "warmupSettings";
  async function getSettings() {
    const data = await storageGet(SETTINGS_KEY);
    const s = data[SETTINGS_KEY] || {};
    const interests = (s.interests || "").trim();
    const aiApiKey = (s.aiApiKey || "").trim();
    return {
      targetHashtags: Array.isArray(s.targetHashtags)
        ? s.targetHashtags.map((h) => String(h).toLowerCase().replace(/^#/, "").trim()).filter(Boolean)
        : [],
      interests,
      // Use the AI only when the user pasted a Groq key AND gave interests.
      useAi: !!(aiApiKey && interests)
    };
  }

  // Append a line to the activity log (kept in session state, capped at 60).
  async function addLog(line) {
    const c = await getState();
    if (!c) return;
    const log = Array.isArray(c.log) ? c.log : [];
    log.unshift({ t: Date.now(), m: line });
    if (log.length > 60) log.length = 60;
    await patchState({ log });
  }

  // Ask the background worker to classify a clip against the user's interests.
  function classifyViaBg(text) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: "CLASSIFY", text }, (res) => {
          void chrome.runtime.lastError;
          resolve(res || { ok: false });
        });
      } catch (e) { resolve({ ok: false }); }
    });
  }

  // ---- Language detection (is this a US / English feed?) ------------------
  const EN_STOPWORDS = new Set([
    "the", "and", "you", "this", "for", "that", "with", "your", "are", "was",
    "have", "not", "but", "all", "out", "get", "like", "love", "when", "what",
    "just", "how", "why", "who", "she", "his", "her", "they", "them", "were",
    "here", "there", "about", "from", "will", "one", "day", "guys", "video",
    "girl", "make", "best", "new", "check", "watch", "part", "story", "now"
  ]);

  // Common markers of *other* Latin-script languages (es/pt/fr/de/it/etc.) so
  // Spanish/Portuguese/French captions are classified as non-English too.
  const OTHER_STOPWORDS = new Set([
    // Spanish
    "que", "los", "las", "con", "por", "para", "una", "este", "esta", "muy",
    "mas", "pero", "como", "esto", "eres", "tienes", "hola", "gracias", "amor",
    // Portuguese
    "voce", "nao", "uma", "isso", "muito", "seu", "sua", "obrigado", "gente",
    // French
    "les", "des", "une", "pour", "avec", "vous", "est", "pas", "plus", "tout",
    "je", "ne", "moi", "toi", "bonjour", "merci",
    // German
    "und", "ich", "nicht", "das", "ist", "mit", "ein", "auch", "sehr", "aber",
    // Italian
    "che", "non", "per", "con", "una", "sono", "piu", "come", "questo", "ciao",
    // Indonesian / Malay / Tagalog (very common on TikTok)
    "yang", "dan", "ini", "itu", "aku", "kamu", "tidak", "saya", "ang", "nang",
    "mga", "ako", "mahal", "banget"
  ]);

  // Returns "en" | "other" | "unknown"
  function detectLanguage(text) {
    if (!text) return "unknown";
    // Drop urls, mentions and hashtags - hashtags are often English even on
    // non-English content and would bias the result.
    const cleaned = text
      .replace(/https?:\/\/\S+/g, " ")
      .replace(/[#@][\w\u00C0-\uFFFF]+/g, " ");

    const latin = (cleaned.match(/[A-Za-z]/g) || []).length;
    // Non-Latin scripts: Cyrillic, Arabic, Hebrew, CJK, Hiragana/Katakana,
    // Hangul, Thai, Devanagari.
    const nonLatin = (cleaned.match(
      /[\u0400-\u04FF\u0600-\u06FF\u0590-\u05FF\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF\u0E00-\u0E7F\u0900-\u097F]/g
    ) || []).length;
    // Latin letters carrying diacritics strongly suggest a non-English language.
    const accented = (cleaned.match(/[\u00C0-\u024F]/g) || []).length;

    const letters = latin + nonLatin;
    if (letters < 3) return "unknown"; // too little text to judge

    // Strong presence of a non-Latin script => not an English feed.
    if (nonLatin > 0 && nonLatin / letters > 0.2) return "other";

    // Score Latin text: English markers vs other-language markers.
    const words = cleaned.toLowerCase().match(/[a-z\u00C0-\u024F']+/g) || [];
    let enHits = 0, otherHits = 0;
    for (const w of words) {
      if (EN_STOPWORDS.has(w)) enHits++;
      if (OTHER_STOPWORDS.has(w.replace(/[\u00C0-\u024F]/g, ""))) otherHits++;
    }
    if (accented >= 2) otherHits++; // accents lean non-English

    if (otherHits > enHits && otherHits >= 1) return "other";
    if (enHits >= 1 && enHits >= otherHits) return "en";
    // Latin, but no strong signal either way.
    return "unknown";
  }

  // Extract hashtags (lowercased, no leading '#') from a caption.
  function extractHashtags(text) {
    const out = [];
    const re = /#([A-Za-z0-9_\u00C0-\uFFFF]+)/g;
    let m;
    while ((m = re.exec(text || "")) !== null) out.push(m[1].toLowerCase());
    return out;
  }

  // Free, offline keyword match: does the clip text mention any of the user's
  // interest terms? Used on its own (no key needed) and as the AI fallback.
  function matchesInterests(text, interests) {
    if (!text || !interests) return false;
    const hay = text.toLowerCase().replace(/[#@]/g, " ");
    const terms = interests.toLowerCase().split(/[,\n;]+/)
      .map((t) => t.trim()).filter((t) => t.length >= 2);
    for (const term of terms) {
      // Multi-word phrase: accept a plain substring hit.
      if (term.length >= 4 && term.indexOf(" ") !== -1 && hay.indexOf(term) !== -1) {
        return true;
      }
      // Otherwise match each word on a word boundary (so "nba" or "f1" hit as
      // whole words but don't match inside unrelated words).
      for (const w of term.split(/\s+/)) {
        if (w.length < 2) continue;
        const esc = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        if (new RegExp("(^|[^a-z0-9])" + esc + "([^a-z0-9]|$)").test(hay)) {
          return true;
        }
      }
    }
    return false;
  }

  // ---- DOM helpers --------------------------------------------------------
  function vh() { return window.innerHeight || document.documentElement.clientHeight; }

  // Best guess at the video the user is currently looking at.
  function activeVideo() {
    const vids = Array.from(document.querySelectorAll("video"));
    const center = vh() / 2;
    let best = null, bestScore = -Infinity;
    for (const v of vids) {
      const r = v.getBoundingClientRect();
      if (r.height < 80 || r.width < 60) continue;
      const visible = Math.max(0, Math.min(r.bottom, vh()) - Math.max(r.top, 0));
      const centerDist = Math.abs((r.top + r.bottom) / 2 - center);
      // Prefer large, in-view, playing videos closest to viewport center.
      let score = visible - centerDist * 0.5;
      if (!v.paused) score += 500;
      if (score > bestScore) { bestScore = score; best = v; }
    }
    return best;
  }

  // Return the innerText of the on-screen element matching `selector` whose
  // center is closest to the middle of the viewport (i.e. the active video).
  function nearestText(selector) {
    const nodes = Array.from(document.querySelectorAll(selector));
    const center = vh() / 2;
    let best = null, bestDist = Infinity;
    for (const n of nodes) {
      const r = n.getBoundingClientRect();
      if (r.height === 0 || r.width === 0) continue;
      // Must be roughly in view (skip off-screen items in the virtualized feed).
      if (r.bottom < 0 || r.top > vh()) continue;
      const d = Math.abs((r.top + r.bottom) / 2 - center);
      if (d < bestDist) { bestDist = d; best = n; }
    }
    return best ? (best.innerText || "").trim() : "";
  }

  // The description/caption nearest the viewport center.
  function activeDescription() {
    return nearestText(
      '[data-e2e="video-desc"],[data-e2e="browse-video-desc"],[data-e2e="search-card-desc"]'
    );
  }

  // The creator's handle / display name for the active video.
  function activeAuthorText() {
    return [
      nearestText('[data-e2e="video-author-uniqueid"],[data-e2e="browse-username"]'),
      nearestText('[data-e2e="video-author-nickname"],[data-e2e="browse-nickname"]')
    ].filter(Boolean).join(" ");
  }

  // Text rendered ON the video: auto-captions (CC), subtitles, and text
  // stickers that TikTok draws as DOM elements over the player, plus the video
  // element's own aria-label / alt (TikTok often puts the spoken caption
  // there). Text burned into the raw video pixels still needs a vision model.
  function activeOverlayText() {
    const overlay = nearestText([
      '[data-e2e="video-caption"]', '[data-e2e*="caption" i]',
      '[class*="Caption"]', '[class*="caption"]',
      '[class*="Subtitle"]', '[class*="subtitle"]', '[class*="Cc"]',
      '[class*="StickerText"]', '[class*="TextSticker"]', '[class*="text-sticker"]'
    ].join(","));
    const v = activeVideo();
    const meta = v
      ? [v.getAttribute("aria-label"), v.getAttribute("alt"), v.getAttribute("title")]
          .filter(Boolean).join(" ")
      : "";
    return [overlay, meta].filter(Boolean).join(" ").trim();
  }

  // Everything textual we can associate with the active clip: caption, author,
  // and any on-screen overlay/subtitle/aria text - used for the language and
  // topic checks so a clip is judged on what's actually shown, not just its
  // hashtags.
  function activeText() {
    return [activeDescription(), activeAuthorText(), activeOverlayText()]
      .filter(Boolean).join("  ");
  }

  // The like button for the video currently in view.
  function activeLikeButton() {
    const icons = Array.from(document.querySelectorAll(
      '[data-e2e="like-icon"],[data-e2e="browse-like-icon"]'
    ));
    const center = vh() / 2;
    let best = null, bestDist = Infinity;
    for (const icon of icons) {
      const btn = icon.closest("button") || icon.parentElement;
      if (!btn) continue;
      const r = btn.getBoundingClientRect();
      if (r.height === 0) continue;
      const d = Math.abs((r.top + r.bottom) / 2 - center);
      if (d < bestDist) { bestDist = d; best = btn; }
    }
    return best;
  }

  // Has this video already been liked? (icon turns TikTok red ~ rgb(254,44,85))
  function isAlreadyLiked(btn) {
    if (!btn) return false;
    if (btn.getAttribute("aria-pressed") === "true") return true;
    const svg = btn.querySelector("svg");
    if (!svg) return false;
    const el = svg.querySelector("path") || svg;
    const fill = getComputedStyle(el).fill || "";
    const color = getComputedStyle(el).color || "";
    return /254,\s*44,\s*85/.test(fill) || /254,\s*44,\s*85/.test(color);
  }

  // A stable-ish signature so we don't like the same clip twice.
  function videoSignature(video, desc) {
    const src = (video && (video.currentSrc || video.src)) || "";
    return (src.split("?")[0] || "") + "|" + desc.slice(0, 60);
  }

  // ---- Actions ------------------------------------------------------------

  // Wait until the active video plays through once (or a timeout), then
  // resolve. TikTok clips loop, so "ended" often never fires - we also watch
  // currentTime approaching duration.
  function waitForVideoEnd(video, maxWait) {
    return new Promise((resolve) => {
      if (!video) return void setTimeout(() => resolve("no-video"), pick(CFG.randomWatchMs));
      let done = false;
      const finish = (reason) => {
        if (done) return;
        done = true;
        cleanup();
        resolve(reason);
      };
      const onEnded = () => finish("ended");
      const onTime = () => {
        if (video.duration && isFinite(video.duration) &&
            video.currentTime >= video.duration - 0.35) {
          finish("reached-end");
        }
      };
      const to = setTimeout(() => finish("timeout"), maxWait);
      function cleanup() {
        video.removeEventListener("ended", onEnded);
        video.removeEventListener("timeupdate", onTime);
        clearTimeout(to);
      }
      video.addEventListener("ended", onEnded);
      video.addEventListener("timeupdate", onTime);
    });
  }

  function humanMouseJiggle() {
    // A tiny, low-frequency signal that a cursor exists on the page.
    if (Math.random() > 0.3) return;
    const x = rndInt(50, Math.max(60, window.innerWidth - 50));
    const y = rndInt(50, Math.max(60, vh() - 50));
    document.dispatchEvent(new MouseEvent("mousemove", {
      clientX: x, clientY: y, bubbles: true
    }));
  }

  async function likeActiveVideo() {
    const btn = activeLikeButton();
    if (!btn) return { ok: false, reason: "no-button" };
    if (isAlreadyLiked(btn)) return { ok: false, reason: "already-liked" };

    // Move toward the button first, then click - not an instant robotic hit.
    const r = btn.getBoundingClientRect();
    document.dispatchEvent(new MouseEvent("mousemove", {
      clientX: Math.round(r.left + r.width / 2),
      clientY: Math.round(r.top + r.height / 2),
      bubbles: true
    }));
    await sleep(rnd(120, 480));
    btn.click();
    await sleep(400);
    return { ok: true };
  }

  // Advance to the next video. Primary method is the ArrowDown key (what the
  // web player natively listens for); we verify and fall back to a wheel event.
  async function goToNext(direction) {
    const before = activeVideo();
    const beforeSrc = before ? (before.currentSrc || before.src) : "";

    const key = direction === "up" ? "ArrowUp" : "ArrowDown";
    const keyCode = direction === "up" ? 38 : 40;
    const opts = { key, code: key, keyCode, which: keyCode, bubbles: true, cancelable: true };
    document.body.dispatchEvent(new KeyboardEvent("keydown", opts));
    document.body.dispatchEvent(new KeyboardEvent("keyup", opts));

    await sleep(rnd(700, 1400));

    // Did it actually move? If not, try a wheel gesture on the feed.
    const after = activeVideo();
    const afterSrc = after ? (after.currentSrc || after.src) : "";
    if (afterSrc && afterSrc === beforeSrc) {
      const target = after || document.scrollingElement || document.body;
      const deltaY = direction === "up" ? -900 : 900;
      target.dispatchEvent(new WheelEvent("wheel", {
        deltaY, bubbles: true, cancelable: true
      }));
      await sleep(rnd(700, 1200));
    }
  }

  // Text of the "Not interested" menu item, with a few localized fallbacks in
  // case the UI language isn't English.
  const NOT_INTERESTED_RE =
    /(not interested|no me interesa|n[a\u00E3]o (me )?interess|pas int[\u00E9e]ress|kein interesse|\u043D\u0435 \u0438\u043D\u0442\u0435\u0440\u0435\u0441\u0443\u0435\u0442|\u043D\u0435 \u0446\u0456\u043A\u0430\u0432\u0438\u0442\u044C|\u4E0D\u611F\u5174\u8DA3|\u4E0D\u611F\u8208\u8DA3|\u8208\u5473\u304C\u306A\u3044|\uAD00\uC2EC\s*\uC5C6\uC74C|\u0E44\u0E21\u0E48\u0E2A\u0E19\u0E43\u0E08)/i;

  // Fire a full, realistic click on an element (pointer + mouse + click +
  // native .click()) so TikTok's handlers react on both mobile and desktop.
  function clickEl(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const cx = Math.round(r.left + r.width / 2);
    const cy = Math.round(r.top + r.height / 2);
    const o = { bubbles: true, cancelable: true, clientX: cx, clientY: cy };
    try { el.dispatchEvent(new PointerEvent("pointerdown", { ...o, pointerId: 1, isPrimary: true })); } catch (e) {}
    el.dispatchEvent(new MouseEvent("mousedown", o));
    try { el.dispatchEvent(new PointerEvent("pointerup", { ...o, pointerId: 1, isPrimary: true })); } catch (e) {}
    el.dispatchEvent(new MouseEvent("mouseup", o));
    el.dispatchEvent(new MouseEvent("click", o));
    if (typeof el.click === "function") { try { el.click(); } catch (e) {} }
    return true;
  }

  // Find the "more options" (3-dots) control for the active video. On TikTok
  // it sits in the top-right corner of the clip. We match known hooks plus any
  // button whose icon is an ellipsis (an svg with >=3 dots/circles).
  function findMoreButton() {
    const v = activeVideo();
    const vr = v ? v.getBoundingClientRect()
                 : { top: 0, bottom: vh(), left: 0, right: window.innerWidth };
    const candidates = [];
    document.querySelectorAll(
      '[data-e2e*="more" i],[data-e2e*="option" i],button[aria-label*="more" i],' +
      '[aria-label*="More" i],[aria-label*="option" i],button[aria-haspopup]'
    ).forEach((el) => candidates.push(el));
    // Ellipsis-icon buttons (3 dots are usually 3 <circle>/<ellipse>/<rect>).
    document.querySelectorAll('button,div[role="button"],span[role="button"],a[role="button"]')
      .forEach((b) => {
        const svg = b.querySelector("svg");
        if (!svg) return;
        const dots = svg.querySelectorAll("circle,ellipse").length;
        if (dots >= 3) candidates.push(b);
      });

    let best = null, bestScore = -Infinity;
    for (const el of candidates) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.bottom < vr.top - 20 || r.top > vr.bottom + 20) continue; // near the clip
      // Prefer top-right: more right and more toward the top scores higher.
      const score = (r.left + r.right) / 2 - (r.top + r.bottom) / 2;
      if (score > bestScore) { bestScore = score; best = el; }
    }
    return best;
  }

  // Open the 3-dots menu for the active clip. Returns true if it clicked one.
  async function openMoreMenu() {
    const btn = findMoreButton();
    if (!btn) return false;
    clickEl(btn);
    await sleep(rnd(400, 750));
    return true;
  }

  // Open the per-video options popover via a long-press on the video (fallback
  // for layouts without a visible 3-dots button). On mobile (Kiwi) the app
  // listens to *touch* events; on desktop it's pointer/mouse. We fire both.
  async function openVideoMenu() {
    const v = activeVideo();
    const target = v ? (v.closest("div") || v) : null;
    if (!target) return false;
    const r = target.getBoundingClientRect();
    const cx = Math.round(r.left + r.width / 2);
    const cy = Math.round(r.top + r.height / 2);

    // --- Touch long-press (mobile) ---
    let touch = null;
    try {
      touch = new Touch({ identifier: Date.now() % 100000, target, clientX: cx, clientY: cy,
        pageX: cx, pageY: cy, radiusX: 8, radiusY: 8, force: 1 });
    } catch (e) { touch = null; }
    const touchInit = touch
      ? { bubbles: true, cancelable: true, touches: [touch], targetTouches: [touch], changedTouches: [touch] }
      : null;
    if (touchInit) {
      try { target.dispatchEvent(new TouchEvent("touchstart", touchInit)); } catch (e) {}
    }

    // --- Pointer/mouse long-press (desktop) ---
    const base = {
      bubbles: true, cancelable: true, clientX: cx, clientY: cy,
      pointerId: 1, button: 0, buttons: 1, isPrimary: true, pointerType: "touch"
    };
    try { target.dispatchEvent(new PointerEvent("pointerdown", base)); } catch (e) {}
    target.dispatchEvent(new MouseEvent("mousedown", base));

    await sleep(rnd(700, 1000)); // hold long enough to trigger the long-press

    if (touchInit) {
      const endInit = { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [touch] };
      try { target.dispatchEvent(new TouchEvent("touchend", endInit)); } catch (e) {}
    }
    try { target.dispatchEvent(new PointerEvent("pointerup", { ...base, buttons: 0 })); } catch (e) {}
    target.dispatchEvent(new MouseEvent("mouseup", { ...base, buttons: 0 }));

    await sleep(rnd(350, 700));
    return true;
  }

  // Find a visible, short-text menu item matching a regex (e.g. "Not interested").
  function findMenuItem(re) {
    const nodes = document.querySelectorAll(
      'div[role="menuitem"],li,button,span,div,p'
    );
    for (const n of nodes) {
      const t = (n.textContent || "").trim();
      if (!t || t.length > 40) continue;
      if (!re.test(t)) continue;
      const r = n.getBoundingClientRect();
      if (r.height > 0 && r.width > 0) return n;
    }
    return null;
  }

  // Tell TikTok we're not interested in the current clip so it stops
  // recommending similar videos. Opens the 3-dots menu (primary) or long-press
  // (fallback), then clicks "Not interested". Returns true if clicked.
  async function markNotInterested() {
    for (let attempt = 0; attempt < 3; attempt++) {
      // Maybe the menu is already open from a previous attempt.
      let item = findMenuItem(NOT_INTERESTED_RE);
      if (!item) {
        const opened = await openMoreMenu();      // primary: the 3-dots button
        item = findMenuItem(NOT_INTERESTED_RE);
        if (!item && !opened) {                    // fallback: long-press
          await openVideoMenu();
          item = findMenuItem(NOT_INTERESTED_RE);
        }
        if (!item) { await sleep(350); item = findMenuItem(NOT_INTERESTED_RE); }
      }
      if (item) {
        await sleep(rnd(150, 400));
        clickEl(item);
        await sleep(rnd(450, 800));
        return true;
      }
      // Close whatever opened and retry.
      document.body.dispatchEvent(new KeyboardEvent("keydown", {
        key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true
      }));
      await sleep(300);
    }
    return false;
  }

  // ---- The warmup loop ----------------------------------------------------

  const likedSignatures = new Set();

  function onFeed() {
    const p = location.pathname;
    // For You feed lives at "/", "/foryou", or localized roots like "/en".
    const feedish = p === "/" || /\/foryou/i.test(p) || /^\/[a-z]{2}(\/)?$/i.test(p);
    return feedish && !!activeVideo();
  }

  async function ensureFeed() {
    if (onFeed()) return true;
    // If we're on a profile / detail page, go back to the For You feed once.
    if (!/tiktok\.com\/?$/.test(location.href) && location.pathname !== "/") {
      await setStatus("Opening the For You feed...");
      location.href = "https://www.tiktok.com/";
      return false; // page will reload; content script restarts
    }
    // On the root but no video yet - give the SPA a moment to render.
    for (let i = 0; i < 20 && !activeVideo(); i++) await sleep(1000);
    return !!activeVideo();
  }

  async function maybeLike(state, canLike) {
    // Only ever like clips we're happy to engage with (English, or a target
    // hashtag we deliberately chose).
    if (!canLike) return false;
    if (state.likesDone >= state.likesPlanned) return false;

    const now = Date.now();
    const schedule = state.likeSchedule || [];
    const dueIdx = schedule.findIndex(
      (s) => !s.fired && now >= s.at - 0 && now <= s.at + CFG.likeGraceMs
    );
    // Also allow catching up if we blew past a due time (e.g. long videos).
    const overdueIdx = schedule.findIndex((s) => !s.fired && now > s.at + CFG.likeGraceMs);
    const idx = dueIdx !== -1 ? dueIdx : overdueIdx;
    if (idx === -1) return false;

    const video = activeVideo();
    const desc = activeDescription();
    const sig = videoSignature(video, desc);
    if (likedSignatures.has(sig)) return false;

    // Watch a bit more of the clip before liking - humans don't like instantly.
    await setStatus("Watching before a like...");
    await sleep(pick(CFG.preLikeWatchMs));
    if (stopRequested) return false;

    const res = await likeActiveVideo();
    if (res.ok) {
      likedSignatures.add(sig);
      schedule[idx].fired = true;
      const cur = await getState();
      const likesDone = (cur.likesDone || 0) + 1;
      await patchState({
        likeSchedule: schedule,
        likesDone,
        status: `Liked a video (${likesDone}/${state.likesPlanned})`
      });
      return true;
    }
    if (res.reason === "already-liked") {
      // Someone/we already liked it; consume this slot anyway to stay on plan.
      schedule[idx].fired = true;
      await patchState({ likeSchedule: schedule });
    }
    return false;
  }

  async function runLoop() {
    if (running) return;
    running = true;
    stopRequested = false;

    try {
      while (!stopRequested) {
        const state = await getState();
        if (!state || !state.active) break;
        if (Date.now() >= state.endTime) {
          // Content-side stop (in case the alarm didn't fire because the
          // service worker was asleep). Background alarm also handles this.
          await patchState({ active: false, status: "Completed (1.5h finished)" });
          break;
        }

        // Don't churn the feed in a background tab - pause until visible.
        if (document.visibilityState !== "visible") {
          await setStatus("Paused (tab in background) - keep this tab open");
          await sleep(3000);
          continue;
        }

        if (!(await ensureFeed())) {
          await setStatus("Waiting for the For You feed to load...");
          await sleep(2500);
          continue;
        }

        humanMouseJiggle();

        // --- Read + classify the current video ---
        const tStart = Date.now(); // when we started dealing with this clip
        const settings = await getSettings();
        const video = activeVideo();
        const desc = activeDescription();
        // Classify language from ALL on-screen text (caption + author +
        // overlay/subtitle), not just hashtags, so a non-English clip is caught
        // even when its hashtags are English.
        const clipText = activeText();
        const lang = detectLanguage(clipText);
        const tags = extractHashtags(desc);
        const isTarget = settings.targetHashtags.length > 0 &&
          tags.some((t) => settings.targetHashtags.includes(t));
        // Short caption snippet + elapsed helper, both used in the activity log.
        const snip = (desc || "").replace(/\s+/g, " ").trim().slice(0, 30);
        const secs = () => ((Date.now() - tStart) / 1000).toFixed(1);

        const cur = await getState();
        const patch = { videosWatched: (cur.videosWatched || 0) + 1 };
        if (lang === "en") patch.englishCount = (cur.englishCount || 0) + 1;
        else if (lang === "other") patch.nonEnglishCount = (cur.nonEnglishCount || 0) + 1;
        else patch.unknownCount = (cur.unknownCount || 0) + 1;

        // Surface a warning if the feed stays non-English.
        const en = patch.englishCount || cur.englishCount || 0;
        const other = patch.nonEnglishCount || cur.nonEnglishCount || 0;
        const totalJudged = en + other;
        if (totalJudged >= 8 && other / totalJudged > 0.5) {
          patch.warning = "Feed is still mostly non-English. Set your region/IP to the United States (VPN) and restart for an English feed.";
        } else if (totalJudged >= 8) {
          patch.warning = "";
        }
        await patchState(patch);

        // ================= Decision =================
        // 1) Non-English  -> 1-2s glance, "Not interested", skip (train EN feed).
        // 2) Target tag   -> watch fully, then wait 1-10s (deliberate warm-up).
        // 3) Everything else (English / unknown) -> brief 2-5s glance.

        // --- 1) Non-English clip: glance ~1-2s, reject, skip ---
        if (lang === "other") {
          await setStatus("Non-English -> skipping");
          await sleep(pick(CFG.rejectWatchMs)); // 1-2s glance (fractional ms)
          if (stopRequested) break;

          const beforeSrc = video ? (video.currentSrc || video.src) : "";
          const ok = await markNotInterested(); // best-effort; may auto-advance
          const c = await getState();
          await patchState({
            notInterestedCount: (c.notInterestedCount || 0) + (ok ? 1 : 0),
            skippedNonEnCount: (c.skippedNonEnCount || 0) + 1,
            status: ok ? "Marked 'Not interested'" : "Skipped non-English clip"
          });

          await sleep(pick([180, 620])); // tiny, jittery pause
          await addLog(`SKIP non-English (${secs()}s)${ok ? " +NotInterested" : ""} | "${snip}"`);
          const after = activeVideo();
          const afterSrc = after ? (after.currentSrc || after.src) : "";
          if (!afterSrc || afterSrc === beforeSrc) await goToNext("down");
          continue; // don't watch/like a clip we rejected
        }

        // --- Topic relevance (AI when enabled, else free offline keywords) ---
        // relevance: true = matches interests, false = off-topic (hard skip),
        // null = undecided -> hashtag/organic behavior.
        let relevance = null;
        let relevanceSrc = "";
        const hasInterests = !!settings.interests;

        let aiNote = "";
        if (settings.useAi && !isTarget && clipText) {
          await setStatus("AI: checking relevance...");
          const r = await classifyViaBg(clipText);
          if (r && r.ok) { relevance = !!r.relevant; relevanceSrc = "AI"; }
          else if (r && r.reason) aiNote = " [AI " + r.reason + " -> keywords]";
          if (stopRequested) break;
        }
        // Free offline fallback (AI off, or AI errored/rate-limited): a caption
        // that mentions an interest term is treated as relevant. Absence isn't
        // a hard skip here - keyword matching is too weak to reject on.
        if (relevance === null && hasInterests && !isTarget && clipText) {
          if (matchesInterests(clipText, settings.interests)) {
            relevance = true; relevanceSrc = "keyword";
          }
        }

        const wantFull = isTarget || relevance === true;

        // --- Like handling (English, target hashtag, or relevant topic) ---
        const freshState = await getState();
        const liked = await maybeLike(freshState, lang === "en" || wantFull);
        if (stopRequested) break;
        const likeTag = liked ? " +LIKE" : "";

        if (relevance === false) {
          // --- Off-topic (AI): skip fast (~1-2s) ---
          const c = await getState();
          await patchState({
            skippedIrrelevantCount: (c.skippedIrrelevantCount || 0) + 1,
            status: "Off-topic - skipping"
          });
          await sleep(pick(CFG.offTopicSkipMs));
          await addLog(`SKIP off-topic [AI] (${secs()}s) | "${snip}"`);
        } else if (wantFull) {
          // --- Relevant / target: watch fully, then a 1-10s pause ---
          const c = await getState();
          const why = isTarget ? "target #" :
            (relevanceSrc === "AI" ? "AI relevant" : "interest match");
          await patchState({
            targetViewsCount: (c.targetViewsCount || 0) + 1,
            status: why + " - watching fully"
          });
          await waitForVideoEnd(video, CFG.maxWatchMs);
          if (stopRequested) break;
          await sleep(pick(CFG.targetPostEndDelayMs)); // 1-10s after it ends
          await addLog(`FULL ${secs()}s [${why}]${likeTag}${aiNote} | "${snip}"`);
        } else if (hasInterests) {
          // --- Topic filter set but this clip didn't match: skip fast (~1-2s),
          // no lingering, so off-topic clips don't eat 7-10s. ---
          await setStatus(`Off-topic - skipping (${lang === "en" ? "EN" : "?"})`);
          await sleep(pick(CFG.offTopicSkipMs));
          await addLog(`SKIP no-match ${secs()}s${aiNote}${likeTag} | "${snip}"`);
        } else if (settings.targetHashtags.length > 0) {
          // --- Hashtag filter only, not a target tag: brief 2-5s glance ---
          await setStatus(`Browsing (${lang === "en" ? "EN" : "?"})`);
          if (Math.random() < 0.08) await sleep(pick([6000, 12000]));
          else await sleep(pickLow(CFG.briefWatchMs));
          await addLog(`BRIEF ${secs()}s [not a target #]${likeTag} | "${snip}"`);
        } else {
          // --- Nothing configured: organic watch (end or random) ---
          await setStatus(`Watching (${lang === "en" ? "EN" : "?"})`);
          if (Math.random() < CFG.waitForEndProbability) {
            await waitForVideoEnd(video, CFG.maxWatchMs);
            if (stopRequested) break;
            await sleep(pick(CFG.postEndDelayMs));
          } else {
            await sleep(Math.min(pick(CFG.randomWatchMs), CFG.maxWatchMs));
          }
          await addLog(`WATCH ${secs()}s [organic]${likeTag} | "${snip}"`);
        }
        if (stopRequested) break;

        // Rarely glance back up like a real viewer, then continue down.
        if (Math.random() < CFG.scrollBackProbability) {
          await goToNext("up");
          await sleep(pick([1500, 4000]));
        }

        await sleep(pick(CFG.interVideoPauseMs));
        await goToNext("down");
      }
    } catch (e) {
      await setStatus("Error - see console").catch(() => {});
      // eslint-disable-next-line no-console
      console.error("[TikTok Warmup] loop error:", e);
    } finally {
      running = false;
    }
  }

  // ---- Wiring -------------------------------------------------------------
  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg) return;
    if (msg.type === "WARMUP_START") {
      likedSignatures.clear();
      runLoop();
    } else if (msg.type === "WARMUP_STOP") {
      stopRequested = true;
    }
  });

  // On (re)load, resume automatically if a session is still active & in-window.
  (async () => {
    const state = await getState();
    if (state && state.active && Date.now() < state.endTime) {
      runLoop();
    }
  })();

  // Re-check periodically in case messages were missed (SPA quirks, sleeping
  // service worker) so the loop reliably starts/stops.
  setInterval(async () => {
    const state = await getState();
    if (!state) return;
    if (state.active && Date.now() < state.endTime && !running &&
        document.visibilityState === "visible") {
      runLoop();
    }
    if ((!state.active || Date.now() >= state.endTime) && running) {
      stopRequested = true;
    }
  }, 5000);
})();
