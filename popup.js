// popup.js - the little control panel. Talks to the background worker and
// polls warmup state from chrome.storage to keep the numbers live.

const SETTINGS_KEY = "warmupSettings";

const els = {
  dot: document.getElementById("dot"),
  status: document.getElementById("status"),
  warning: document.getElementById("warning"),
  timeLeft: document.getElementById("timeLeft"),
  likes: document.getElementById("likes"),
  videos: document.getElementById("videos"),
  english: document.getElementById("english"),
  skipped: document.getElementById("skipped"),
  targets: document.getElementById("targets"),
  tags: document.getElementById("tags"),
  likesInput: document.getElementById("likesInput"),
  saved: document.getElementById("saved"),
  saveBtn: document.getElementById("saveBtn"),
  startBtn: document.getElementById("startBtn"),
  stopBtn: document.getElementById("stopBtn")
};

function fmtDuration(ms) {
  if (ms <= 0) return "0m";
  const totalMin = Math.round(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

// ---- Callback-wrapped storage (works on Kiwi's older Chromium too) ----
function storageGet(key) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(key, (d) => { void chrome.runtime.lastError; resolve(d || {}); });
    } catch (e) { resolve({}); }
  });
}
function storageSet(obj) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.set(obj, () => { void chrome.runtime.lastError; resolve(); });
    } catch (e) { resolve(); }
  });
}

function send(type) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type }, (res) => { void chrome.runtime.lastError; resolve(res); });
  });
}

// ---- Hashtag settings ----
function parseTags(raw) {
  return (raw || "")
    .split(/[\s,]+/)
    .map((t) => t.toLowerCase().replace(/^#/, "").trim())
    .filter(Boolean);
}

function clampLikes(v) {
  let n = parseInt(v, 10);
  if (!isFinite(n) || n < 0) n = 0;
  if (n > 50) n = 50;
  return n;
}

async function loadSettings() {
  const data = await storageGet(SETTINGS_KEY);
  const s = data[SETTINGS_KEY] || {};
  const tags = Array.isArray(s.targetHashtags) ? s.targetHashtags : [];
  els.tags.value = tags.join(", ");
  els.likesInput.value = typeof s.likesPerSession === "number" ? s.likesPerSession : 2;
}

async function saveSettings() {
  const targetHashtags = parseTags(els.tags.value);
  const likesPerSession = clampLikes(els.likesInput.value);
  await storageSet({ [SETTINGS_KEY]: { targetHashtags, likesPerSession } });
  els.tags.value = targetHashtags.join(", ");
  els.likesInput.value = likesPerSession;
  els.saved.textContent =
    `Saved: ${likesPerSession} like(s), ${targetHashtags.length} hashtag(s)`;
  setTimeout(() => { els.saved.textContent = ""; }, 2500);
}

function render(state) {
  const active = !!(state && state.active && Date.now() < state.endTime);

  els.startBtn.classList.toggle("hidden", active);
  els.stopBtn.classList.toggle("hidden", !active);

  if (!state) {
    els.dot.className = "dot idle";
    els.status.textContent = "Idle - not started yet";
    els.timeLeft.textContent = "-";
    els.likes.textContent = "-";
    els.videos.textContent = "0";
    els.english.textContent = "-";
    els.skipped.textContent = "0";
    els.targets.textContent = "0";
    els.warning.classList.add("hidden");
    return;
  }

  els.dot.className = "dot " + (active ? "active" : "done");
  els.status.textContent = state.status || (active ? "Running..." : "Idle");

  els.timeLeft.textContent = active
    ? fmtDuration(state.endTime - Date.now())
    : (state.endedAt ? "done" : "-");

  els.likes.textContent = `${state.likesDone || 0} / ${state.likesPlanned || 0}`;
  els.videos.textContent = state.videosWatched || 0;

  // English % of all videos watched.
  const watched = state.videosWatched || 0;
  const en = state.englishCount || 0;
  els.english.textContent = watched > 0
    ? `${Math.round((en / watched) * 100)}%`
    : "-";

  els.skipped.textContent = state.skippedNonEnCount || 0;
  els.targets.textContent = state.targetViewsCount || 0;

  if (state.warning) {
    els.warning.textContent = state.warning;
    els.warning.classList.remove("hidden");
  } else {
    els.warning.classList.add("hidden");
  }
}

async function refresh() {
  const res = await send("GET_STATE");
  render(res && res.state);
}

els.saveBtn.addEventListener("click", saveSettings);
els.tags.addEventListener("blur", saveSettings);
els.likesInput.addEventListener("change", saveSettings);

els.startBtn.addEventListener("click", async () => {
  els.startBtn.disabled = true;
  await saveSettings();     // make sure the latest hashtags are stored first
  await send("START");
  els.startBtn.disabled = false;
  refresh();
});

els.stopBtn.addEventListener("click", async () => {
  await send("STOP");
  refresh();
});

// Live updates while the popup is open.
setInterval(refresh, 1000);
loadSettings();
refresh();
