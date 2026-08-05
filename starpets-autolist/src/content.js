/* Точка входа content-скрипта: HUD, обработка сообщений из popup/настроек. */
(() => {
  const SP = window.__SP;
  if (!SP || window.__spAutolistBooted) return;
  window.__spAutolistBooted = true;

  const hud = new SP.Hud().mount();
  const runner = new SP.Runner(hud);
  SP.hud = hud;
  SP.runner = runner;

  SP.loadSettings().then((s) => {
    runner.settings = s;
    hud.setDryRun(s.dryRun);
    hud.log('Готово. Откройте инвентарь MM2 и нажмите «Старт».');
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    (async () => {
      switch (msg && msg.type) {
        case 'sp-start':
          runner.start();
          sendResponse({ ok: true });
          break;

        case 'sp-stop':
          runner.stop('из popup');
          sendResponse({ ok: true });
          break;

        case 'sp-status': {
          const s = runner.settings;
          sendResponse({
            ok: true,
            running: runner.running,
            stats: runner.stats,
            dryRun: s.dryRun,
            cards: SP.findItemCards(s).length,
          });
          break;
        }

        case 'sp-settings-changed': {
          const s = await SP.loadSettings();
          runner.settings = s;
          hud.setDryRun(s.dryRun);
          sendResponse({ ok: true });
          break;
        }

        case 'sp-detect': {
          const s = await SP.loadSettings();
          const cards = SP.findItemCards(s);
          const modal = SP.findModal(s);
          if (cards[0]) {
            cards.forEach((c) => flash(c));
          }
          sendResponse({
            ok: true,
            cards: cards.length,
            sample: cards[0] ? SP.textOf(cards[0]).slice(0, 60) : '',
            cardSelector: cards[0] ? SP.buildSelector(cards[0]) : '',
            selected: cards.filter(SP.isCardSelected).length,
            bulk: !!SP.findBulkSubmit(s, cards),
            modal: !!modal,
            submit: modal ? !!SP.findModalSubmit(modal, s) : false,
            selectAll: modal ? SP.findAllSelectAll(modal, s).length : 0,
          });
          break;
        }

        case 'sp-pick': {
          const sel = await SP.pick(msg.label || 'элемент');
          sendResponse({ ok: true, selector: sel });
          break;
        }

        default:
          sendResponse({ ok: false, error: 'unknown message' });
      }
    })();
    return true; // ответ асинхронный
  });

  function flash(el) {
    const r = el.getBoundingClientRect();
    const box = document.createElement('div');
    Object.assign(box.style, {
      position: 'fixed',
      left: r.left + 'px',
      top: r.top + 'px',
      width: r.width + 'px',
      height: r.height + 'px',
      border: '2px solid #3ddc84',
      background: 'rgba(61,220,132,.12)',
      borderRadius: '6px',
      zIndex: 2147483500,
      pointerEvents: 'none',
      transition: 'opacity .4s',
    });
    document.body.appendChild(box);
    setTimeout(() => (box.style.opacity = '0'), 1200);
    setTimeout(() => box.remove(), 1700);
  }
})();
