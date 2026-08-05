const KEY = 'sp_autolist_settings';

const DEFAULTS = {
  flow: 'batch',
  batchSize: 10,
  selectDelay: 220,
  selectVerifyTimeout: 700,
  selectAllPasses: 4,
  manualWaitTimeout: 180000,
  cardSelectSelector: '',
  bulkSubmitSelector: '',
  dryRun: true,
  limit: 0,
  itemDelayMin: 700,
  itemDelayMax: 1400,
  actionDelay: 320,
  modalTimeout: 9000,
  maxConsecutiveErrors: 6,
  setQuantityToMax: true,
  clickMinPriceButton: false,
  requirePrice: true,
  autoScroll: true,
  maxScrollAttempts: 6,
  scrollWait: 1200,
  nameFilter: '',
  skipTexts: ['на продаже', 'выставлен', 'выставлено', 'listed', 'on sale'],
  itemSelector: '',
  modalSelector: '',
  selectAllSelector: '',
  submitSelector: '',
  priceInputSelector: '',
  selectAllTexts: ['выбрать все', 'выбрать всё', 'выделить все', 'выбрать всех', 'все', 'select all'],
  submitTexts: ['выставить на продажу', 'выставить', 'продать', 'разместить', 'sell', 'list item', 'list'],
  confirmTexts: ['подтвердить', 'подтверждаю', 'да', 'ок', 'confirm', 'yes'],
  closeTexts: ['закрыть', 'отмена', 'close', 'cancel'],
  minPriceTexts: ['минимальная цена', 'мин. цена', 'минимальная', 'min price', 'lowest'],
  successTexts: ['успешно', 'выставлен', 'добавлен', 'success', 'listed'],
};

const fields = [...document.querySelectorAll('[data-key]')];

function show(text, err) {
  const m = document.getElementById('msg');
  m.textContent = text;
  m.className = err ? 'err' : '';
  setTimeout(() => (m.textContent = ''), 2500);
}

async function load() {
  const got = await chrome.storage.local.get(KEY);
  const s = { ...DEFAULTS, ...(got[KEY] || {}) };
  for (const el of fields) {
    const key = el.dataset.key;
    const val = s[key];
    if (el.type === 'checkbox') el.checked = !!val;
    else if (el.hasAttribute('data-list')) el.value = (Array.isArray(val) ? val : []).join(', ');
    else el.value = val ?? '';
  }
}

async function save() {
  const patch = {};
  for (const el of fields) {
    const key = el.dataset.key;
    if (el.type === 'checkbox') patch[key] = el.checked;
    else if (el.hasAttribute('data-list'))
      patch[key] = el.value.split(',').map((s) => s.trim()).filter(Boolean);
    else if (el.type === 'number') patch[key] = Math.max(0, parseInt(el.value, 10) || 0);
    else patch[key] = el.value.trim();
  }
  if (patch.itemDelayMax < patch.itemDelayMin) patch.itemDelayMax = patch.itemDelayMin;

  const got = await chrome.storage.local.get(KEY);
  await chrome.storage.local.set({ [KEY]: { ...(got[KEY] || {}), ...patch } });
  notifyTab();
  show('Сохранено');
}

async function starpetsTab() {
  const tabs = await chrome.tabs.query({ url: ['https://*.starpets.gg/*', 'https://starpets.gg/*', 'https://*.starpets.com/*', 'https://starpets.com/*'] });
  return tabs.find((t) => t.active) || tabs[0] || null;
}

async function notifyTab() {
  const tab = await starpetsTab();
  if (tab) chrome.tabs.sendMessage(tab.id, { type: 'sp-settings-changed' }).catch(() => {});
}

document.getElementById('save').onclick = save;
document.getElementById('reset').onclick = async () => {
  await chrome.storage.local.set({ [KEY]: { ...DEFAULTS } });
  await load();
  notifyTab();
  show('Сброшено к значениям по умолчанию');
};

for (const btn of document.querySelectorAll('[data-pick]')) {
  btn.onclick = async () => {
    const tab = await starpetsTab();
    if (!tab) return show('Откройте вкладку со starpets', true);
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
    try {
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'sp-pick', label: btn.dataset.label });
      if (res && res.selector) {
        document.querySelector(`[data-key="${btn.dataset.pick}"]`).value = res.selector;
        await save();
      }
    } catch (_) {
      show('Скрипт не запущен на вкладке — обновите её (F5)', true);
    }
  };
}

load();
