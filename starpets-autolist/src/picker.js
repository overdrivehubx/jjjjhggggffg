/* «Пипетка»: пользователь наводит и кликает по элементу — получаем CSS-селектор. */
(() => {
  const SP = (window.__SP = window.__SP || {});

  let active = null;

  function stop() {
    if (!active) return;
    document.removeEventListener('mousemove', active.onMove, true);
    document.removeEventListener('click', active.onClick, true);
    document.removeEventListener('keydown', active.onKey, true);
    active.box.remove();
    active.tip.remove();
    active = null;
  }

  /** Возвращает промис с CSS-селектором либо null (Esc). */
  function pick(fieldLabel) {
    stop();
    return new Promise((resolve) => {
      const box = document.createElement('div');
      Object.assign(box.style, {
        position: 'fixed',
        pointerEvents: 'none',
        border: '2px solid #3ddc84',
        background: 'rgba(61,220,132,.12)',
        borderRadius: '4px',
        zIndex: 2147483600,
        transition: 'all .05s linear',
      });
      const tip = document.createElement('div');
      Object.assign(tip.style, {
        position: 'fixed',
        top: '12px',
        left: '50%',
        transform: 'translateX(-50%)',
        background: '#171a21',
        color: '#e8ecf4',
        font: '13px/1.4 -apple-system, Segoe UI, Roboto, sans-serif',
        padding: '8px 14px',
        borderRadius: '10px',
        border: '1px solid #2b3140',
        zIndex: 2147483600,
        pointerEvents: 'none',
        boxShadow: '0 8px 24px rgba(0,0,0,.4)',
      });
      tip.textContent = `Кликните по элементу: ${fieldLabel} · Esc — отмена`;
      document.body.append(box, tip);

      let current = null;

      const onMove = (e) => {
        const el = document.elementFromPoint(e.clientX, e.clientY);
        if (!el || el === box || el === tip) return;
        current = el;
        const r = el.getBoundingClientRect();
        Object.assign(box.style, {
          left: r.left + 'px',
          top: r.top + 'px',
          width: r.width + 'px',
          height: r.height + 'px',
        });
      };
      const onClick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const el = current || document.elementFromPoint(e.clientX, e.clientY);
        const sel = el ? SP.buildSelector(el) : '';
        stop();
        resolve(sel || null);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          stop();
          resolve(null);
        }
      };

      active = { box, tip, onMove, onClick, onKey };
      document.addEventListener('mousemove', onMove, true);
      document.addEventListener('click', onClick, true);
      document.addEventListener('keydown', onKey, true);
    });
  }

  SP.pick = pick;
  SP.stopPick = stop;
})();
