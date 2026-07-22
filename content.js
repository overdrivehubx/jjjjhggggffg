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
    // How close to the scheduled like time we consider "due" (ms).
    likeGraceMs: 4 * 60 * 1000,
    // Occasionally (rarely) scroll back up one, like a real person.
    scrollBackProbability: 0.04
  };

  // ---- Small utilities ----------------------------------------------------
  const rnd = (min, max) => min + Math.random() * (max - min);
  const rndInt = (min, max) => Math.floor(rnd(min, max + 1));
  const pick = (range) => rnd(range[0], range[1]);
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

  // ---- Language detection (is this a US / English feed?) ------------------
  const EN_STOPWORDS = [
    "the", "and", "you", "this", "for", "that", "with", "your", "are", "was",
    "have", "not", "but", "all", "out", "get", "like", "love", "when", "what",
    "just", "how", "why", "who", "she", "his", "her", "they", "them", "were",
    "here", "there", "about", "from", "will", "one", "day", "guys", "video"
  ];

  // Returns "en" | "other" | "unknown"
  function detectLanguage(text) {
    if (!text) return "unknown";
    // Drop urls, mentions and hashtags - hashtags are often English even on
    // non-English content and would bias the result.
    const cleaned = text
      .replace(/https?:\/\/\S+/g, " ")
      .replace(/[#@][\w\u00C0-\uFFFF]+/g, " ");

    const latin = (cleaned.match(/[A-Za-z]/g) || []).length;
    // Common non-Latin scripts: Cyrillic, Arabic, Hebrew, CJK, Hiragana/
    // Katakana, Hangul, Thai, Devanagari.
    const nonLatin = (cleaned.match(
      /[\u0400-\u04FF\u0600-\u06FF\u0590-\u05FF\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF\u0E00-\u0E7F\u0900-\u097F]/g
    ) || []).length;

    const letters = latin + nonLatin;
    if (letters < 3) return "unknown"; // too little text to judge

    // Strong presence of a non-Latin script => not an English feed.
    if (nonLatin > 0 && nonLatin / letters > 0.25) return "other";

    // Mostly Latin - confirm it actually looks like English words.
    const words = cleaned.toLowerCase().match(/[a-z']+/g) || [];
    const hits = words.filter((w) => EN_STOPWORDS.includes(w)).length;
    if (latin / letters > 0.7) {
      if (hits >= 1 || words.length <= 3) return "en";
      // Latin but no English markers (could be es/fr/pt/etc.).
      return "unknown";
    }
    return "unknown";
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

  // The description/caption nearest the viewport center.
  function activeDescription() {
    const nodes = Array.from(document.querySelectorAll(
      '[data-e2e="video-desc"],[data-e2e="browse-video-desc"],[data-e2e="search-card-desc"]'
    ));
    const center = vh() / 2;
    let best = null, bestDist = Infinity;
    for (const n of nodes) {
      const r = n.getBoundingClientRect();
      if (r.height === 0) continue;
      const d = Math.abs((r.top + r.bottom) / 2 - center);
      if (d < bestDist) { bestDist = d; best = n; }
    }
    return best ? (best.innerText || "").trim() : "";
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

  // Open the per-video options popover via a long-press on the video, which is
  // how TikTok web exposes "Not interested" / "Report".
  async function openVideoMenu() {
    const v = activeVideo();
    const target = v ? (v.closest("div") || v) : null;
    if (!target) return false;
    const r = target.getBoundingClientRect();
    const cx = Math.round(r.left + r.width / 2);
    const cy = Math.round(r.top + r.height / 2);
    const base = {
      bubbles: true, cancelable: true, clientX: cx, clientY: cy,
      pointerId: 1, button: 0, buttons: 1, isPrimary: true, pointerType: "mouse"
    };
    try { target.dispatchEvent(new PointerEvent("pointerdown", base)); } catch (e) {}
    target.dispatchEvent(new MouseEvent("mousedown", base));
    await sleep(rnd(680, 950)); // hold long enough to trigger the long-press
    try { target.dispatchEvent(new PointerEvent("pointerup", { ...base, buttons: 0 })); } catch (e) {}
    target.dispatchEvent(new MouseEvent("mouseup", { ...base, buttons: 0 }));
    await sleep(rnd(350, 650));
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

  // Tell TikTok we're not interested in the current (non-English) clip so it
  // stops recommending similar videos. Returns true if the option was clicked.
  async function markNotInterested() {
    for (let attempt = 0; attempt < 2; attempt++) {
      // Maybe it's already open from a previous attempt.
      let item = findMenuItem(NOT_INTERESTED_RE);
      if (!item) {
        await openVideoMenu();
        item = findMenuItem(NOT_INTERESTED_RE);
      }
      if (item) {
        await sleep(rnd(150, 450));
        item.click();
        await sleep(rnd(500, 900));
        return true;
      }
      await sleep(400);
    }
    // Close any popover we opened but couldn't use, so it doesn't block scrolling.
    document.body.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true
    }));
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

  async function maybeLike(state, lang) {
    // Only ever like on a confirmed English clip.
    if (lang !== "en") return false;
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
        const video = activeVideo();
        const desc = activeDescription();
        const lang = detectLanguage(desc);

        const cur = await getState();
        const patch = { videosWatched: (cur.videosWatched || 0) + 1 };
        if (lang === "en") patch.englishCount = (cur.englishCount || 0) + 1;
        else if (lang === "other") patch.nonEnglishCount = (cur.nonEnglishCount || 0) + 1;
        else patch.unknownCount = (cur.unknownCount || 0) + 1;

        // Surface a warning if the feed clearly isn't US / English.
        const en = patch.englishCount || cur.englishCount || 0;
        const other = patch.nonEnglishCount || cur.nonEnglishCount || 0;
        const totalJudged = en + other;
        if (totalJudged >= 8 && other / totalJudged > 0.5) {
          patch.warning = "Feed still isn't US / English despite marking clips 'Not interested'. Set your region/IP to the United States (VPN) and restart.";
        } else if (totalJudged >= 8) {
          patch.warning = "";
        }
        await patchState(patch);

        // --- Non-English clip -> mark "Not interested" and move on ---
        // This trains the recommender to stop showing similar (non-EN) videos.
        if (lang === "other") {
          await setStatus("Non-English clip -> marking 'Not interested'");
          await sleep(pick([1200, 3000])); // brief, human-ish pause before acting
          if (stopRequested) break;

          const beforeSrc = video ? (video.currentSrc || video.src) : "";
          const ok = await markNotInterested();
          const c = await getState();
          await patchState({
            notInterestedCount: (c.notInterestedCount || 0) + (ok ? 1 : 0),
            status: ok
              ? "Marked 'Not interested' (non-English)"
              : "Couldn't find 'Not interested' - skipping clip"
          });

          await sleep(pick(CFG.interVideoPauseMs));
          // TikTok usually auto-advances after "Not interested"; only scroll if
          // it didn't actually move on.
          const after = activeVideo();
          const afterSrc = after ? (after.currentSrc || after.src) : "";
          if (!ok || !afterSrc || afterSrc === beforeSrc) {
            await goToNext("down");
          }
          continue; // don't watch/like a clip we just rejected
        }

        const freshState = await getState();
        await setStatus(`Watching (${lang === "en" ? "EN" : "?"})`);

        // --- Maybe drop a like (English feeds only) ---
        await maybeLike(freshState, lang);
        if (stopRequested) break;

        // --- Decide how long to watch, then scroll on ---
        const useEnd = Math.random() < CFG.waitForEndProbability;
        if (useEnd) {
          await waitForVideoEnd(video, CFG.maxWatchMs);
          if (stopRequested) break;
          await sleep(pick(CFG.postEndDelayMs)); // 1-3s after it ends
        } else {
          await sleep(Math.min(pick(CFG.randomWatchMs), CFG.maxWatchMs));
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
