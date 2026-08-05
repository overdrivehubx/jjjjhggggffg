/* Набор сценариев для Runner на фейковой странице. */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const EXT = path.join(__dirname, '..');

function makeWorld({ items = 8, withSelectAll = true, submitWorks = true, listedEvery = 0, emptyPrice = false } = {}) {
  const html = `<!DOCTYPE html><html><body>
    <div class="grid">
      ${Array.from({ length: items }, (_, i) => `
        <div class="item-card">
          <img src="https://cdn.example/pet${i}.png">
          <div class="name">Item ${i}</div>
          ${listedEvery && i % listedEvery === 0 ? '<div class="badge">На продаже</div>' : ''}
        </div>`).join('')}
    </div>
    <div class="modal-root" style="display:none"><div class="modal">
      <div class="modal-title">Выставить предмет</div>
      ${withSelectAll ? '<button class="select-all">Выбрать всё</button>' : ''}
      <label>Цена<input class="price" value="${emptyPrice ? '' : '120'}"></label>
      <button class="submit-btn">Выставить на продажу</button>
      <button class="close-btn">Закрыть</button>
    </div></div>
  </body></html>`;

  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://starpets.gg/inventory' });
  const { window } = dom;
  const { document } = window;
  const ZERO = { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() {} };
  window.Element.prototype.getBoundingClientRect = function () {
    for (let n = this; n && n.nodeType === 1; n = n.parentElement) if (n.style && n.style.display === 'none') return ZERO;
    const big = this.classList && this.classList.contains('modal');
    const w = big ? 400 : 120, h = big ? 300 : 120;
    return { x: 10, y: 10, left: 10, top: 10, right: 10 + w, bottom: 10 + h, width: w, height: h, toJSON() {} };
  };
  window.Element.prototype.scrollIntoView = function () {};
  window.HTMLElement.prototype.scrollIntoView = function () {};
  window.scrollTo = function () {};

  const modalRoot = document.querySelector('.modal-root');
  const state = { openCard: null, selectedAll: false, listed: [], selectAllClicks: 0, closeClicks: 0 };
  const bind = (card) =>
    card.addEventListener('click', () => {
      state.openCard = card;
      state.selectedAll = false;
      modalRoot.style.display = 'block';
    });
  document.querySelectorAll('.item-card').forEach(bind);
  const sa = document.querySelector('.select-all');
  if (sa) sa.addEventListener('click', () => { state.selectedAll = true; state.selectAllClicks++; });
  document.querySelector('.submit-btn').addEventListener('click', () => {
    if (!state.openCard || !submitWorks) return; // «зависшее» окно
    state.listed.push({ name: state.openCard.querySelector('.name').textContent, all: state.selectedAll });
    state.openCard.remove();
    state.openCard = null;
    modalRoot.style.display = 'none';
  });
  document.querySelector('.close-btn').addEventListener('click', () => {
    state.closeClicks++;
    modalRoot.style.display = 'none';
    state.openCard = null;
  });

  let store = {};
  window.chrome = {
    storage: { local: { get: async (k) => ({ [k]: store[k] }), set: async (o) => Object.assign(store, o), remove: async (k) => delete store[k] } },
    runtime: { sendMessage: () => Promise.resolve(), onMessage: { addListener() {} } },
  };
  for (const f of ['src/utils.js', 'src/config.js', 'src/finder.js', 'src/hud.js', 'src/picker.js', 'src/runner.js']) {
    window.eval(fs.readFileSync(path.join(EXT, f), 'utf8'));
  }
  return { window, document, state, store };
}

async function run(worldOpts, settingsOverride) {
  const w = makeWorld(worldOpts);
  const SP = w.window.__SP;
  const settings = {
    ...SP.DEFAULTS, dryRun: false, itemDelayMin: 0, itemDelayMax: 0, actionDelay: 2,
    modalTimeout: 600, scrollWait: 30, maxScrollAttempts: 1, ...settingsOverride,
  };
  w.store['sp_autolist_settings'] = settings;
  const runner = new SP.Runner(new SP.Hud().mount());
  await runner.start();
  return { ...w, runner, stats: runner.stats };
}

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail });
  console.log(`${cond ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
}

(async () => {
  // 1. обычный прогон
  let r = await run({ items: 8 });
  check('обычный прогон: все 8 выставлены', r.stats.listed === 8 && r.state.listed.length === 8, `listed=${r.stats.listed}, failed=${r.stats.failed}`);
  check('«Выбрать всё» нажато на каждом', r.state.selectAllClicks === 8, `кликов=${r.state.selectAllClicks}`);

  // 2. тестовый режим
  r = await run({ items: 5 }, { dryRun: true });
  check('тестовый режим ничего не выставляет', r.state.listed.length === 0 && r.stats.skipped === 5, `listed=${r.state.listed.length}, skipped=${r.stats.skipped}`);
  check('тестовый режим закрывает окно', r.state.closeClicks === 5, `закрытий=${r.state.closeClicks}`);

  // 3. предметы без кнопки «выбрать всё»
  r = await run({ items: 4, withSelectAll: false });
  check('без «Выбрать всё» всё равно выставляет', r.stats.listed === 4, `listed=${r.stats.listed}`);

  // 4. лимит
  r = await run({ items: 10 }, { limit: 3 });
  check('лимит соблюдается', r.stats.listed === 3 && r.state.listed.length === 3, `listed=${r.stats.listed}`);

  // 5. окно не закрывается → ошибки + авто-стоп
  r = await run({ items: 20, submitWorks: false }, { maxConsecutiveErrors: 4 });
  check('авто-стоп после ошибок подряд', r.stats.failed === 4 && r.stats.listed === 0, `failed=${r.stats.failed}, listed=${r.stats.listed}`);
  check('после ошибки окно закрывается', r.state.closeClicks >= 4, `закрытий=${r.state.closeClicks}`);

  // 6. пропуск уже выставленных (каждый 2-й помечен «На продаже»)
  r = await run({ items: 8, listedEvery: 2 });
  check('уже выставленные пропущены', r.stats.skipped === 4 && r.stats.listed === 4, `skipped=${r.stats.skipped}, listed=${r.stats.listed}`);

  // 7. пустая цена → защита
  r = await run({ items: 3, emptyPrice: true });
  check('пустая цена блокирует выставление', r.stats.listed === 0 && r.state.listed.length === 0, `listed=${r.stats.listed}, failed=${r.stats.failed}`);
  r = await run({ items: 3, emptyPrice: true }, { requirePrice: false });
  check('с выключенной проверкой цены выставляет', r.stats.listed === 3, `listed=${r.stats.listed}`);

  // 8. фильтр по названию
  r = await run({ items: 6 }, { nameFilter: 'Item 3' });
  check('фильтр по названию', r.stats.listed === 1 && r.state.listed[0].name === 'Item 3', `listed=${r.stats.listed}`);

  const bad = results.filter((x) => !x.ok);
  console.log(`\n${bad.length ? '❌ ПРОВАЛЕНО: ' + bad.length : '✅ ВСЕ ' + results.length + ' ПРОВЕРОК ПРОЙДЕНЫ'}`);
  process.exit(bad.length ? 1 : 0);
})();
