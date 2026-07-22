// background.js - service worker.
// Owns the warmup session lifecycle: start/stop, the hard 90-minute stop,
// and the schedule of when the 1-2 likes are allowed to happen.
// The actual DOM interaction lives in content.js.

const DEFAULTS = {
  sessionMinutes: 90,   // total warmup length (~1.5 hours)
  minLikes: 1,
  maxLikes: 2,
  // Likes are placed inside this fraction-of-session window so they never
  // happen right at the start or right at the very end.
  likeWindow: [0.2, 0.9],
  minLikeGapMinutes: 15 // minimum spacing between the two likes
};

const STORAGE_KEY = "warmup";
const ALARM_STOP = "warmup-hard-stop";

// ---- Callback-wrapped API helpers -------------------------------------------
// Kiwi Browser runs an older Chromium where chrome.* APIs are callback-based
// (the promise form isn't guaranteed). These wrappers work everywhere.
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

function tabsQuery(query) {
  return new Promise((resolve) => {
    try {
      chrome.tabs.query(query, (tabs) => {
        void chrome.runtime.lastError;
        resolve(tabs || []);
      });
    } catch (e) { resolve([]); }
  });
}

function sendToTab(tabId, msg) {
  try {
    chrome.tabs.sendMessage(tabId, msg, () => { void chrome.runtime.lastError; });
  } catch (e) { /* tab may not have the content script yet */ }
}

function rand(min, max) {
  return min + Math.random() * (max - min);
}

// Spread `count` likes across the session as absolute timestamps. Works for
// any count (0 => none). Keeps a minimum gap when it fits, otherwise packs
// them evenly across the like window.
function scheduleLikes(startTime, endTime, count) {
  if (!count || count < 1) return [];
  const span = endTime - startTime;
  const [lo, hi] = DEFAULTS.likeWindow;
  // Shrink the required gap so lots of likes still fit in the window.
  const windowMs = (hi - lo) * span;
  const desiredGap = DEFAULTS.minLikeGapMinutes * 60 * 1000;
  const minGap = Math.min(desiredGap, (windowMs / (count + 1)) * 0.6);

  let times = [];
  for (let attempt = 0; attempt < 60 && times.length < count; attempt++) {
    const candidates = [];
    for (let i = 0; i < count; i++) {
      candidates.push(startTime + rand(lo, hi) * span);
    }
    candidates.sort((a, b) => a - b);
    let ok = true;
    for (let i = 1; i < candidates.length; i++) {
      if (candidates[i] - candidates[i - 1] < minGap) { ok = false; break; }
    }
    if (ok) times = candidates;
  }
  // Fallback: evenly spaced across the window (with a little jitter).
  if (times.length < count) {
    times = [];
    for (let i = 0; i < count; i++) {
      const base = lo + (hi - lo) * (i + 1) / (count + 1);
      const jitter = (hi - lo) * 0.04 * (Math.random() - 0.5);
      times.push(startTime + (base + jitter) * span);
    }
  }
  return times.map((t) => ({ at: Math.round(t), fired: false }));
}

// How many likes to schedule: the user's chosen number if set, else random 1-2.
function resolveLikeCount(settings) {
  const n = settings && settings.likesPerSession;
  if (typeof n === "number" && isFinite(n) && n >= 0) {
    return Math.min(Math.round(n), 50); // sane cap
  }
  return Math.random() < 0.5 ? DEFAULTS.minLikes : DEFAULTS.maxLikes;
}

async function getState() {
  const data = await storageGet(STORAGE_KEY);
  return data[STORAGE_KEY] || null;
}

async function setState(patch) {
  const cur = (await getState()) || {};
  const next = { ...cur, ...patch, lastUpdate: Date.now() };
  await storageSet({ [STORAGE_KEY]: next });
  return next;
}

async function getSettings() {
  const data = await storageGet("warmupSettings");
  return data.warmupSettings || {};
}

async function startSession() {
  const now = Date.now();
  const endTime = now + DEFAULTS.sessionMinutes * 60 * 1000;
  const settings = await getSettings();
  const likeCount = resolveLikeCount(settings);
  const likeSchedule = scheduleLikes(now, endTime, likeCount);

  const state = {
    active: true,
    startTime: now,
    endTime,
    sessionMinutes: DEFAULTS.sessionMinutes,
    likeSchedule,
    likesPlanned: likeSchedule.length,
    likesDone: 0,
    videosWatched: 0,
    englishCount: 0,
    nonEnglishCount: 0,
    unknownCount: 0,
    notInterestedCount: 0,
    skippedNonEnCount: 0,
    skippedIrrelevantCount: 0,
    targetViewsCount: 0,
    status: "Starting...",
    warning: "",
    lastUpdate: now
  };
  await storageSet({ [STORAGE_KEY]: state });

  // Hard stop even if no tab is in the foreground to run the content loop.
  chrome.alarms.clear(ALARM_STOP);
  chrome.alarms.create(ALARM_STOP, { when: endTime });

  // Nudge an existing TikTok tab so the content script picks the session up
  // immediately instead of waiting for its next poll.
  const tabs = await tabsQuery({ url: "*://*.tiktok.com/*" });
  for (const t of tabs) sendToTab(t.id, { type: "WARMUP_START" });

  return state;
}

async function stopSession(reason) {
  chrome.alarms.clear(ALARM_STOP);
  const cur = await getState();
  if (!cur) return null;
  const next = await setState({
    active: false,
    status: reason || "Stopped",
    endedAt: Date.now()
  });
  const tabs = await tabsQuery({ url: "*://*.tiktok.com/*" });
  for (const t of tabs) sendToTab(t.id, { type: "WARMUP_STOP" });
  return next;
}

// ---- Optional AI relevance filter ------------------------------------------
// Given the on-screen text of a clip and the user's interests, ask a (free)
// LLM whether the clip is relevant. Returns { ok, relevant } or { ok:false }.
// The background page makes the cross-origin call (it holds the host perms and
// isn't subject to the page CSP). Falls back gracefully on any error.

const aiCache = new Map(); // textSig -> boolean (best-effort, per worker life)

function parseRelevant(raw) {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw);
    if (typeof j.relevant === "boolean") return j.relevant;
  } catch (e) { /* not clean JSON, fall through */ }
  const m = /"?relevant"?\s*[:=]\s*(true|false)/i.exec(raw);
  if (m) return m[1].toLowerCase() === "true";
  if (/\byes\b/i.test(raw)) return true;
  if (/\bno\b/i.test(raw)) return false;
  return null;
}

async function callGroq(key, model, interests, text) {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({
      model: model || "llama-3.1-8b-instant",
      temperature: 0,
      max_tokens: 12,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content:
          "You decide if a short video matches a user's interests. Reply ONLY " +
          "with JSON {\"relevant\": true} or {\"relevant\": false}." },
        { role: "user", content:
          "User interests: " + interests +
          "\nVideo text (caption/author/on-screen): \"\"\"" + text + "\"\"\"" +
          "\nIs it relevant to the user's interests?" }
      ]
    })
  });
  if (res.status === 429) return { rate: true };
  if (!res.ok) return { error: "http " + res.status };
  const data = await res.json();
  const content = data && data.choices && data.choices[0] &&
    data.choices[0].message && data.choices[0].message.content;
  return { relevant: parseRelevant(content) };
}

async function callGemini(key, model, interests, text) {
  const m = model || "gemini-2.0-flash";
  const url = "https://generativelanguage.googleapis.com/v1beta/models/" +
    m + ":generateContent?key=" + encodeURIComponent(key);
  const prompt =
    "Decide if a short video matches the user's interests. Reply ONLY with " +
    "JSON {\"relevant\": true} or {\"relevant\": false}.\nUser interests: " +
    interests + "\nVideo text (caption/author/on-screen): \"\"\"" + text + "\"\"\"";
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 12, responseMimeType: "application/json" }
    })
  });
  if (res.status === 429) return { rate: true };
  if (!res.ok) return { error: "http " + res.status };
  const data = await res.json();
  const content = data && data.candidates && data.candidates[0] &&
    data.candidates[0].content && data.candidates[0].content.parts &&
    data.candidates[0].content.parts[0] && data.candidates[0].content.parts[0].text;
  return { relevant: parseRelevant(content) };
}

async function classifyRelevance(text, settingsOverride) {
  const settings = settingsOverride || (await getSettings());
  if (!settings.aiEnabled) return { ok: false, reason: "disabled" };
  const key = (settings.aiApiKey || "").trim();
  const interests = (settings.interests || "").trim();
  if (!key || !interests) return { ok: false, reason: "not-configured" };
  const clip = (text || "").trim().slice(0, 600);
  if (clip.length < 2) return { ok: false, reason: "no-text" };

  const sig = clip.slice(0, 160);
  if (aiCache.has(sig)) return { ok: true, relevant: aiCache.get(sig), cached: true };

  try {
    const fn = settings.aiProvider === "gemini" ? callGemini : callGroq;
    const out = await fn(key, settings.aiModel, interests, clip);
    if (out.rate) return { ok: false, reason: "rate-limited" };
    if (out.error) return { ok: false, reason: out.error };
    if (typeof out.relevant !== "boolean") return { ok: false, reason: "unparsable" };
    aiCache.set(sig, out.relevant);
    return { ok: true, relevant: out.relevant };
  } catch (e) {
    return { ok: false, reason: "network" };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg && msg.type) {
      case "START":
        sendResponse({ ok: true, state: await startSession() });
        break;
      case "STOP":
        sendResponse({ ok: true, state: await stopSession("Stopped by user") });
        break;
      case "GET_STATE":
        sendResponse({ ok: true, state: await getState() });
        break;
      case "CLASSIFY":
        sendResponse(await classifyRelevance(msg.text));
        break;
      case "TEST_AI": {
        // Ignore the cache and use the settings the popup just entered.
        const s = msg.settings || (await getSettings());
        const r = await classifyRelevance(
          msg.text || "A quick highlight from last night's NBA basketball game.",
          { ...s, aiEnabled: true }
        );
        sendResponse(r);
        break;
      }
      default:
        sendResponse({ ok: false, error: "unknown message" });
    }
  })();
  return true; // keep the channel open for the async response
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_STOP) {
    stopSession("Completed (1.5h finished)");
  }
});
