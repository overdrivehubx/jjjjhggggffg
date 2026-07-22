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
  aiApiKey: document.getElementById("aiApiKey"),
  interests: document.getElementById("interests"),
  testBtn: document.getElementById("testBtn"),
  aiTestResult: document.getElementById("aiTestResult"),
  saved: document.getElementById("saved"),
  saveBtn: document.getElementById("saveBtn"),
  log: document.getElementById("log"),
  clearLogBtn: document.getElementById("clearLogBtn"),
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

function currentSettings() {
  return {
    targetHashtags: parseTags(els.tags.value),
    likesPerSession: clampLikes(els.likesInput.value),
    interests: els.interests.value.trim(),
    aiApiKey: els.aiApiKey.value.trim()
  };
}

async function loadSettings() {
  const data = await storageGet(SETTINGS_KEY);
  const s = data[SETTINGS_KEY] || {};
  els.tags.value = Array.isArray(s.targetHashtags) ? s.targetHashtags.join(", ") : "";
  els.likesInput.value = typeof s.likesPerSession === "number" ? s.likesPerSession : 2;
  els.interests.value = s.interests || "";
  els.aiApiKey.value = s.aiApiKey || "";
}

async function saveSettings() {
  const s = currentSettings();
  await storageSet({ [SETTINGS_KEY]: s });
  els.tags.value = s.targetHashtags.join(", ");
  els.likesInput.value = s.likesPerSession;
  const mode = s.aiApiKey && s.interests ? "AI"
    : (s.interests ? "keywords" : "off");
  els.saved.textContent = `Saved: ${s.likesPerSession} like(s), topics ${mode}`;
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

  els.skipped.textContent =
    (state.skippedNonEnCount || 0) + (state.skippedIrrelevantCount || 0);
  els.targets.textContent = state.targetViewsCount || 0;

  if (state.warning) {
    els.warning.textContent = state.warning;
    els.warning.classList.remove("hidden");
  } else {
    els.warning.classList.add("hidden");
  }

  renderLog(state.log);
}

function fmtTime(t) {
  const d = new Date(t);
  const p = (n) => (n < 10 ? "0" + n : "" + n);
  return p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
}

function renderLog(log) {
  if (!Array.isArray(log) || log.length === 0) {
    els.log.innerHTML = '<span class="log-empty">No activity yet.</span>';
    return;
  }
  const frag = document.createDocumentFragment();
  for (const e of log) {
    const line = document.createElement("span");
    const m = (e.m || "");
    let cls = "watch";
    if (m.startsWith("SKIP")) cls = "skip";
    else if (m.startsWith("FULL")) cls = "full";
    else if (m.startsWith("BRIEF")) cls = "brief";
    line.className = "log-line " + cls;
    const time = document.createElement("span");
    time.className = "lt";
    time.textContent = fmtTime(e.t) + "  ";
    line.appendChild(time);
    line.appendChild(document.createTextNode(m)); // textContent = safe, no HTML
    frag.appendChild(line);
  }
  els.log.innerHTML = "";
  els.log.appendChild(frag);
}

async function refresh() {
  const res = await send("GET_STATE");
  render(res && res.state);
}

els.saveBtn.addEventListener("click", saveSettings);
els.tags.addEventListener("blur", saveSettings);
els.likesInput.addEventListener("change", saveSettings);
els.interests.addEventListener("blur", saveSettings);
els.aiApiKey.addEventListener("blur", saveSettings);

els.clearLogBtn.addEventListener("click", async () => {
  const data = await storageGet("warmup");
  const st = data.warmup;
  if (st) { st.log = []; await storageSet({ warmup: st }); }
  renderLog([]);
});

els.testBtn.addEventListener("click", async () => {
  const s = currentSettings();
  if (!s.aiApiKey || !s.interests) {
    els.aiTestResult.textContent = "Enter interests + API key first";
    return;
  }
  els.aiTestResult.textContent = "Testing...";
  els.testBtn.disabled = true;
  await saveSettings();
  const res = await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "TEST_AI", settings: s }, (r) => {
      void chrome.runtime.lastError; resolve(r || { ok: false });
    });
  });
  els.testBtn.disabled = false;
  if (res && res.ok) {
    els.aiTestResult.textContent =
      `OK - sample judged ${res.relevant ? "relevant" : "not relevant"}`;
  } else {
    const why = (res && res.reason) || "no response";
    els.aiTestResult.textContent = `Failed: ${why}`;
  }
});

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
