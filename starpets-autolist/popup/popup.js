const $ = (id) => document.getElementById(id);
const KEY = 'sp_autolist_settings';

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function send(msg) {
  const tab = await activeTab();
  if (!tab || !/starpets\.(gg|com)/.test(tab.url || '')) {
    $('offsite').classList.remove('hidden');
    return null;
  }
  try {
    const res = await chrome.tabs.sendMessage(tab.id, msg);
    $('offsite').classList.add('hidden');
    return res;
  } catch (_) {
    $('offsite').classList.remove('hidden');
    $('offsite').textContent = 'Скрипт не запущен на странице — обновите вкладку (F5)';
    return null;
  }
}

async function getSettings() {
  const got = await chrome.storage.local.get(KEY);
  return got[KEY] || {};
}

async function patchSettings(patch) {
  const cur = await getSettings();
  await chrome.storage.local.set({ [KEY]: { ...cur, ...patch } });
  await send({ type: 'sp-settings-changed' });
}

function log(msg, kind = '') {
  const box = $('log');
  const line = document.createElement('div');
  if (kind) line.className = kind;
  line.textContent = msg;
  box.appendChild(line);
  while (box.children.length > 60) box.removeChild(box.firstChild);
  box.scrollTop = box.scrollHeight;
}

function renderRunning(running) {
  $('dot').classList.toggle('on', !!running);
  $('start').classList.toggle('hidden', !!running);
  $('stop').classList.toggle('hidden', !running);
}

async function refresh() {
  const s = await getSettings();
  $('dryRun').checked = s.dryRun !== false;
  $('flow').value = s.flow || 'batch';
  $('batchSize').value = s.batchSize ?? 10;
  $('limit').value = s.limit ?? 0;
  $('itemDelayMin').value = s.itemDelayMin ?? 700;
  $('itemDelayMax').value = s.itemDelayMax ?? 1400;
  $('warn').classList.toggle('hidden', s.dryRun === false);

  const st = await send({ type: 'sp-status' });
  if (!st) return;
  renderRunning(st.running);
  $('listed').textContent = st.stats.listed;
  $('skipped').textContent = st.stats.skipped;
  $('failed').textContent = st.stats.failed;
  $('detected').textContent = `Карточек на странице: ${st.cards}`;
}

$('start').onclick = async () => {
  await send({ type: 'sp-start' });
  renderRunning(true);
};
$('stop').onclick = async () => {
  await send({ type: 'sp-stop' });
  renderRunning(false);
};
$('detect').onclick = async () => {
  const r = await send({ type: 'sp-detect' });
  if (!r) return;
  log(`Карточек: ${r.cards}${r.sample ? ' · пример: ' + r.sample : ''}`, r.cards ? 'ok' : 'err');
  if (r.cardSelector) log('Селектор карточки: ' + r.cardSelector);
  log(`Выделено сейчас: ${r.selected} · кнопка «Выставить» на странице: ${r.bulk ? 'найдена' : 'нет'}`, r.bulk ? 'ok' : '');
  if (r.modal) log(`Открыто окно · подтверждение: ${r.submit ? 'да' : 'нет'} · кнопок «выбрать всё»: ${r.selectAll}`);
  else log('Окно сейчас закрыто — для проверки кнопок в окне откройте его вручную');
};
$('options').onclick = () => chrome.runtime.openOptionsPage();

$('dryRun').onchange = (e) => {
  $('warn').classList.toggle('hidden', !e.target.checked);
  patchSettings({ dryRun: e.target.checked });
};
$('flow').onchange = (e) => patchSettings({ flow: e.target.value });

for (const id of ['limit', 'itemDelayMin', 'itemDelayMax', 'batchSize']) {
  $(id).onchange = (e) => patchSettings({ [id]: Math.max(0, parseInt(e.target.value, 10) || 0) });
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'sp-log') log(msg.msg, msg.kind);
});

refresh();
setInterval(refresh, 1500);
