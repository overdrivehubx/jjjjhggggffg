// popup.js - the little control panel. Talks to the background worker and
// polls warmup state from chrome.storage to keep the numbers live.

const els = {
  dot: document.getElementById("dot"),
  status: document.getElementById("status"),
  warning: document.getElementById("warning"),
  timeLeft: document.getElementById("timeLeft"),
  likes: document.getElementById("likes"),
  videos: document.getElementById("videos"),
  english: document.getElementById("english"),
  notInterested: document.getElementById("notInterested"),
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

function send(type) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type }, (res) => resolve(res));
  });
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
    els.notInterested.textContent = "0";
    els.warning.classList.add("hidden");
    return;
  }

  els.dot.className = "dot " + (active ? "active" : "done");
  els.status.textContent = state.status || (active ? "Running..." : "Idle");

  els.timeLeft.textContent = active
    ? fmtDuration(state.endTime - Date.now())
    : (state.endedAt ? "done" : "-");

  els.likes.textContent =
    `${state.likesDone || 0} / ${state.likesPlanned || 0}`;
  els.videos.textContent = state.videosWatched || 0;

  const en = state.englishCount || 0;
  const other = state.nonEnglishCount || 0;
  const judged = en + other;
  els.english.textContent = judged > 0
    ? `${Math.round((en / judged) * 100)}%`
    : "-";
  els.notInterested.textContent = state.notInterestedCount || 0;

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

els.startBtn.addEventListener("click", async () => {
  els.startBtn.disabled = true;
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
refresh();
