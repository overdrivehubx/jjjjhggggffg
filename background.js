// background.js — service worker.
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

function rand(min, max) {
  return min + Math.random() * (max - min);
}

// Pick 1 or 2 likes and spread them across the session as absolute timestamps.
function scheduleLikes(startTime, endTime) {
  const span = endTime - startTime;
  const count = Math.random() < 0.5 ? DEFAULTS.minLikes : DEFAULTS.maxLikes;
  const [lo, hi] = DEFAULTS.likeWindow;
  const minGap = DEFAULTS.minLikeGapMinutes * 60 * 1000;

  let times = [];
  for (let attempt = 0; attempt < 40 && times.length < count; attempt++) {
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
  // Fallback if spacing could never be satisfied (very short sessions).
  if (times.length < count) {
    times = [];
    for (let i = 0; i < count; i++) {
      times.push(startTime + (lo + (hi - lo) * (i + 1) / (count + 1)) * span);
    }
  }
  return times.map((t) => ({ at: Math.round(t), fired: false }));
}

async function getState() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  return data[STORAGE_KEY] || null;
}

async function setState(patch) {
  const cur = (await getState()) || {};
  const next = { ...cur, ...patch, lastUpdate: Date.now() };
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}

async function startSession() {
  const now = Date.now();
  const endTime = now + DEFAULTS.sessionMinutes * 60 * 1000;
  const likeSchedule = scheduleLikes(now, endTime);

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
    status: "Starting…",
    warning: "",
    lastUpdate: now
  };
  await chrome.storage.local.set({ [STORAGE_KEY]: state });

  // Hard stop even if no tab is in the foreground to run the content loop.
  await chrome.alarms.clear(ALARM_STOP);
  chrome.alarms.create(ALARM_STOP, { when: endTime });

  // Nudge an existing TikTok tab so the content script picks the session up
  // immediately instead of waiting for its next poll.
  try {
    const tabs = await chrome.tabs.query({ url: "*://*.tiktok.com/*" });
    for (const t of tabs) {
      chrome.tabs.sendMessage(t.id, { type: "WARMUP_START" }).catch(() => {});
    }
  } catch (e) { /* ignore */ }

  return state;
}

async function stopSession(reason) {
  await chrome.alarms.clear(ALARM_STOP);
  const cur = await getState();
  if (!cur) return null;
  const next = await setState({
    active: false,
    status: reason || "Stopped",
    endedAt: Date.now()
  });
  try {
    const tabs = await chrome.tabs.query({ url: "*://*.tiktok.com/*" });
    for (const t of tabs) {
      chrome.tabs.sendMessage(t.id, { type: "WARMUP_STOP" }).catch(() => {});
    }
  } catch (e) { /* ignore */ }
  return next;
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
