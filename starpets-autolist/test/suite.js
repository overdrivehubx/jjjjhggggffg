/* Сценарные тесты Runner на фейковых страницах (jsdom). */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const EXT = path.join(__dirname, '..');

const SCRIPTS = ['src/utils.js', 'src/config.js', 'src/finder.js', 'src/hud.js', 'src/picker.js', 'src/runner.js'];

function boot(html, decorate) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://starpets.gg/inventory' });
  const { window } = dom;
  const ZERO = { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() {} };
  window.Element.prototype.getBoundingClientRect = function () {
    for (let n = this; n && n.nodeType === 1; n = n.parentElement) if (n.style && n.style.display === 'none') return ZERO;
    const big = this.classList && (this.classList.contains('modal') || this.classList.contains('bar'));
    const w = big ? 400 : 120;
    const h = big ? 300 : 120;
    const top = this.classList && this.classList.contains('bar') ? 600 : 10;
    return { x: 10, y: top, left: 10, top, right: 10 + w, bottom: top + h, width: w, height: h, toJSON() {} };
  };
  window.Element.prototype.scrollIntoView = function () {};
  window.HTMLElement.prototype.scrollIntoView = function () {};
  window.scrollTo = function () {};
  window.document.elementFromPoint = () => null;

  const state = decorate(window);

  const store = {};
  window.chrome = {
    storage: { local: { get: async (k) => ({ [k]: store[k] }), set: async (o) => Object.assign(store, o), remove: async (k) => delete store[k] } },
    runtime: { sendMessage: () => Promise.resolve(), onMessage: { addListener() {} } },
  };
  for (const f of SCRIPTS) window.eval(fs.readFileSync(path.join(EXT, f), 'utf8'));
  return { window, document: window.document, state, store };
}

/**
 * Пакетная страница, как на сайте: выделить карточки → «Выставить» в нижней
 * панели → окно со списком, у каждого предмета «Выбрать всё» → «Выставить».
 */
function batchWorld({
  items = 24,
  selectBy = 'card', // куда кликать для выделения: 'card' | 'checkbox'
  showSelection = true, // отражается ли выделение в разметке
  stacks = true, // есть ли у предметов «Выбрать всё»
  bulkButton = true,
  emptyPrice = false,
  submitWorks = true,
} = {}) {
  const html = `<!DOCTYPE html><html><body>
    <div class="grid">
      ${Array.from({ length: items }, (_, i) => `
        <div class="item-card">
          ${selectBy === 'checkbox' ? '<input type="checkbox" class="pick">' : ''}
          <img src="https://cdn.example/pet${i}.png">
          <div class="name">Item ${i}</div>
        </div>`).join('')}
    </div>
    ${bulkButton ? '<div class="bar" style="display:none"><button class="bulk-submit">Выставить</button></div>' : ''}
    <div class="modal-root" style="display:none"><div class="modal">
      <div class="modal-title">Выставление предметов</div>
      <div class="rows"></div>
      <button class="modal-submit">Выставить</button>
      <button class="close-btn">Закрыть</button>
    </div></div>
  </body></html>`;

  return boot(html, (window) => {
    const doc = window.document;
    const state = { selected: new Set(), listed: [], selectAllClicks: 0, closeClicks: 0, batches: [] };
    const bar = doc.querySelector('.bar');
    const modalRoot = doc.querySelector('.modal-root');
    const rows = doc.querySelector('.rows');
    const syncBar = () => {
      if (bar) bar.style.display = state.selected.size ? 'block' : 'none';
    };

    doc.querySelectorAll('.item-card').forEach((card) => {
      const toggle = () => {
        if (state.selected.has(card)) state.selected.delete(card);
        else state.selected.add(card);
        if (showSelection) card.classList.toggle('item-card--selected', state.selected.has(card));
        syncBar();
      };
      if (selectBy === 'checkbox') {
        const box = card.querySelector('.pick');
        box.addEventListener('click', () => {
          toggle();
          box.checked = state.selected.has(card);
        });
      } else {
        card.addEventListener('click', toggle);
      }
    });

    if (bar) {
      doc.querySelector('.bulk-submit').addEventListener('click', () => {
        if (!state.selected.size) return;
        rows.innerHTML = [...state.selected]
          .map(
            (c) => `<div class="row">
              <span>${c.querySelector('.name').textContent}</span>
              ${stacks ? '<button class="select-all">Выбрать всё</button>' : ''}
              <label>Цена<input class="price" value="${emptyPrice ? '' : '120'}"></label>
            </div>`
          )
          .join('');
        rows.querySelectorAll('.select-all').forEach((b) =>
          b.addEventListener('click', () => {
            state.selectAllClicks++;
            b.classList.add('active');
          })
        );
        modalRoot.style.display = 'block';
      });
    }

    doc.querySelector('.modal-submit').addEventListener('click', () => {
      if (!submitWorks || !state.selected.size) return;
      state.batches.push(state.selected.size);
      for (const c of state.selected) {
        state.listed.push(c.querySelector('.name').textContent);
        c.remove();
      }
      state.selected.clear();
      modalRoot.style.display = 'none';
      syncBar();
    });
    doc.querySelector('.close-btn').addEventListener('click', () => {
      state.closeClicks++;
      modalRoot.style.display = 'none';
    });
    return state;
  });
}

/** Старая страница: клик по карточке открывает окно одного предмета. */
function singleWorld({ items = 8 } = {}) {
  const html = `<!DOCTYPE html><html><body>
    <div class="grid">
      ${Array.from({ length: items }, (_, i) => `
        <div class="item-card"><img src="https://cdn.example/pet${i}.png"><div class="name">Item ${i}</div></div>`).join('')}
    </div>
    <div class="modal-root" style="display:none"><div class="modal">
      <button class="select-all">Выбрать всё</button>
      <label>Цена<input class="price" value="99"></label>
      <button class="submit-btn">Выставить на продажу</button>
      <button class="close-btn">Закрыть</button>
    </div></div>
  </body></html>`;
  return boot(html, (window) => {
    const doc = window.document;
    const state = { open: null, listed: [], selectAllClicks: 0, closeClicks: 0 };
    const modalRoot = doc.querySelector('.modal-root');
    doc.querySelectorAll('.item-card').forEach((c) =>
      c.addEventListener('click', () => {
        state.open = c;
        modalRoot.style.display = 'block';
      })
    );
    doc.querySelector('.select-all').addEventListener('click', () => state.selectAllClicks++);
    doc.querySelector('.submit-btn').addEventListener('click', () => {
      if (!state.open) return;
      state.listed.push(state.open.querySelector('.name').textContent);
      state.open.remove();
      state.open = null;
      modalRoot.style.display = 'none';
    });
    doc.querySelector('.close-btn').addEventListener('click', () => {
      state.closeClicks++;
      modalRoot.style.display = 'none';
      state.open = null;
    });
    return state;
  });
}

const FAST = {
  itemDelayMin: 0, itemDelayMax: 0, actionDelay: 2, selectDelay: 2,
  selectVerifyTimeout: 150, modalTimeout: 500, scrollWait: 20, maxScrollAttempts: 1,
};

async function run(world, settingsOverride) {
  const SP = world.window.__SP;
  world.store['sp_autolist_settings'] = { ...SP.DEFAULTS, dryRun: false, ...FAST, ...settingsOverride };
  const runner = new SP.Runner(new SP.Hud().mount());
  await runner.start();
  return { ...world, runner, stats: runner.stats };
}

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log(`${cond ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
}

(async () => {
  // --- пакетный режим (основной сценарий сайта) ---
  let r = await run(batchWorld({ items: 24 }), { batchSize: 10 });
  check('пакетный: все 24 выставлены', r.stats.listed === 24 && r.state.listed.length === 24, `listed=${r.stats.listed}, failed=${r.stats.failed}`);
  check('пакетный: партии по 10', r.state.batches.join(',') === '10,10,4', `партии=${r.state.batches.join(',')}`);
  check('пакетный: «Выбрать всё» у каждого предмета', r.state.selectAllClicks === 24, `кликов=${r.state.selectAllClicks}`);

  r = await run(batchWorld({ items: 10, selectBy: 'checkbox' }), { batchSize: 5 });
  check('выделение через чекбокс в карточке', r.stats.listed === 10, `listed=${r.stats.listed}, failed=${r.stats.failed}`);

  r = await run(batchWorld({ items: 8, showSelection: false }), { batchSize: 4 });
  check('выделение не видно в разметке — всё равно работает', r.stats.listed === 8, `listed=${r.stats.listed}, партии=${r.state.batches.join(',')}`);

  r = await run(batchWorld({ items: 6, stacks: false }), { batchSize: 6 });
  check('без «Выбрать всё» выставляет', r.stats.listed === 6, `listed=${r.stats.listed}`);

  r = await run(batchWorld({ items: 10 }), { batchSize: 5, dryRun: true });
  check('тестовый режим ничего не выставляет', r.state.listed.length === 0 && r.stats.skipped > 0, `listed=${r.state.listed.length}, skipped=${r.stats.skipped}`);

  r = await run(batchWorld({ items: 30 }), { batchSize: 10, limit: 10 });
  check('лимит соблюдается', r.stats.listed === 10, `listed=${r.stats.listed}`);

  r = await run(batchWorld({ items: 6, bulkButton: false }), { batchSize: 3 });
  check('нет кнопки «Выставить» — ошибка, а не зависание', r.stats.listed === 0 && r.stats.failed > 0, `failed=${r.stats.failed}`);

  r = await run(batchWorld({ items: 30, submitWorks: false }), { batchSize: 5, maxConsecutiveErrors: 3 });
  check('авто-стоп после неудачных партий', r.stats.listed === 0 && r.stats.failed === 15, `failed=${r.stats.failed}`);

  r = await run(batchWorld({ items: 5, emptyPrice: true }), { batchSize: 5 });
  check('пустая цена блокирует выставление', r.stats.listed === 0 && r.state.listed.length === 0, `failed=${r.stats.failed}`);

  // --- полуавтомат: выделяет «пользователь» ---
  const w = batchWorld({ items: 12 });
  setTimeout(() => {
    [...w.document.querySelectorAll('.item-card')].slice(0, 3).forEach((c) => c.dispatchEvent(new w.window.MouseEvent('click', { bubbles: true })));
  }, 250);
  r = await run(w, { flow: 'assist', batchSize: 10, manualWaitTimeout: 4000, maxConsecutiveErrors: 1 });
  check('полуавтомат выставляет выделенное вручную', r.stats.listed === 3 && r.state.selectAllClicks === 3, `listed=${r.stats.listed}, selectAll=${r.state.selectAllClicks}`);

  // --- старый режим «по одному» ---
  r = await run(singleWorld({ items: 6 }), { flow: 'single' });
  check('режим «по одному» работает', r.stats.listed === 6 && r.state.selectAllClicks === 6, `listed=${r.stats.listed}`);

  const bad = results.filter((x) => !x.ok);
  console.log(`\n${bad.length ? '❌ ПРОВАЛЕНО: ' + bad.length + ' из ' + results.length : '✅ ВСЕ ' + results.length + ' ПРОВЕРОК ПРОЙДЕНЫ'}`);
  process.exit(bad.length ? 1 : 0);
})();
