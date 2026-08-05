/* Общие утилиты: ожидания, поиск по тексту, «настоящие» клики. */
(() => {
  const SP = (window.__SP = window.__SP || {});

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /** Нормализация текста: нижний регистр, ё→е, схлопнутые пробелы. */
  function norm(s) {
    return String(s || '')
      .replace(/ /g, ' ')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isVisible(el) {
    if (!el || !el.isConnected || el.nodeType !== 1) return false;
    // самый надёжный способ (Chrome 105+): учитывает display:none у любого предка
    if (typeof el.checkVisibility === 'function') {
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    }
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const st = getComputedStyle(el);
    if (st.visibility === 'hidden' || st.display === 'none') return false;
    if (parseFloat(st.opacity) < 0.05) return false;
    return true;
  }

  function isDisabled(el) {
    if (!el) return true;
    if (el.disabled) return true;
    if (el.getAttribute('aria-disabled') === 'true') return true;
    const cls = norm(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className);
    if (/\bdisabled\b/.test(cls)) return true;
    return false;
  }

  /**
   * Ждём, пока предикат вернёт истинное значение.
   * Возвращает значение предиката либо null по таймауту.
   */
  async function waitFor(pred, { timeout = 12000, interval = 120, abort } = {}) {
    const t0 = Date.now();
    for (;;) {
      if (abort && abort()) return null;
      let v = null;
      try {
        v = pred();
      } catch (_) {
        v = null;
      }
      if (v) return v;
      if (Date.now() - t0 >= timeout) return null;
      await sleep(interval);
    }
  }

  /** Ждём, пока предикат станет ложным. true — дождались, false — таймаут. */
  async function waitGone(pred, opts = {}) {
    const res = await waitFor(() => (pred() ? null : true), opts);
    return !!res;
  }

  /** Собственный текст элемента без учёта глубоко вложенных блоков. */
  function ownText(el) {
    let t = '';
    for (const n of el.childNodes) {
      if (n.nodeType === 3) t += n.nodeValue;
    }
    return norm(t);
  }

  function textOf(el) {
    return norm(el.textContent).slice(0, 200);
  }

  const CLICKABLE = 'button,a,label,[role="button"],[role="checkbox"],input[type="checkbox"],input[type="button"],input[type="submit"],div,span,li,p';

  function looksClickable(el) {
    const tag = el.tagName;
    if (tag === 'BUTTON' || tag === 'A' || tag === 'LABEL' || tag === 'INPUT') return true;
    const role = el.getAttribute('role');
    if (role === 'button' || role === 'checkbox' || role === 'menuitem' || role === 'tab') return true;
    if (el.onclick) return true;
    try {
      if (getComputedStyle(el).cursor === 'pointer') return true;
    } catch (_) {}
    return false;
  }

  /**
   * Поиск кликабельного элемента по списку фраз.
   * Предпочитает точное совпадение и самый глубокий (компактный) элемент.
   */
  function findByText(root, phrases, opts = {}) {
    const all = scoreByText(root, phrases, opts);
    return all.length ? all[0].el : null;
  }

  /**
   * Все подходящие элементы (самые глубокие совпадения, без вложенных дублей).
   * Нужно, когда в окне несколько одинаковых кнопок — например «Выбрать всё»
   * у каждого предмета в списке.
   */
  function findAllByText(root, phrases, opts = {}) {
    const scored = scoreByText(root, phrases, opts);
    const els = scored.map((s) => s.el);
    // если элемент содержит другой найденный — оставляем вложенный
    return els.filter((el) => !els.some((other) => other !== el && el.contains(other)));
  }

  function scoreByText(root, phrases, { exact = false, requireClickable = true, maxLen = 60, exclude = null } = {}) {
    if (!root || !phrases || !phrases.length) return [];
    const wanted = phrases.map(norm).filter(Boolean);
    const scope = root === document ? document.body : root;
    if (!scope) return [];
    const nodes = [scope, ...scope.querySelectorAll(CLICKABLE)];
    const hits = [];

    for (const el of nodes) {
      if (!isVisible(el) || isDisabled(el)) continue;
      if (exclude && exclude(el)) continue;
      let best = null;
      let bestScore = -1;
      const own = ownText(el);
      const full = norm(el.textContent);
      const label = norm(el.getAttribute('aria-label') || el.getAttribute('title') || el.value || '');
      const cands = [own, label, full.length <= maxLen ? full : ''].filter(Boolean);
      if (!cands.length) continue;

      for (const w of wanted) {
        for (const c of cands) {
          let score = -1;
          if (c === w) score = 100;
          else if (!exact && c.includes(w)) score = 60 - Math.min(30, c.length - w.length);
          if (score < 0) continue;
          if (requireClickable && !looksClickable(el)) score -= 25;
          // чем компактнее и глубже элемент — тем лучше
          score += Math.min(20, depth(el)) - Math.min(20, Math.floor(full.length / 20));
          if (score > bestScore) {
            bestScore = score;
            best = el;
          }
        }
      }
      if (best && bestScore >= 10) hits.push({ el: best, score: bestScore });
    }
    hits.sort((a, b) => b.score - a.score);
    return hits;
  }

  function depth(el) {
    let d = 0;
    while ((el = el.parentElement)) d++;
    return d;
  }

  /** Клик с полным набором событий — React/Vue обычно требуют именно этого. */
  function realClick(el) {
    if (!el) return false;
    try {
      el.scrollIntoView({ block: 'center', inline: 'center' });
    } catch (_) {}
    const r = el.getBoundingClientRect();
    const base = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: Math.round(r.left + r.width / 2),
      clientY: Math.round(r.top + r.height / 2),
      button: 0,
      buttons: 1,
    };
    const P = window.PointerEvent;
    if (P) el.dispatchEvent(new P('pointerover', { ...base, pointerId: 1, isPrimary: true }));
    el.dispatchEvent(new MouseEvent('mouseover', base));
    el.dispatchEvent(new MouseEvent('mousemove', base));
    if (P) el.dispatchEvent(new P('pointerdown', { ...base, pointerId: 1, isPrimary: true }));
    el.dispatchEvent(new MouseEvent('mousedown', base));
    try {
      el.focus({ preventScroll: true });
    } catch (_) {}
    if (P) el.dispatchEvent(new P('pointerup', { ...base, buttons: 0, pointerId: 1, isPrimary: true }));
    el.dispatchEvent(new MouseEvent('mouseup', { ...base, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('click', { ...base, buttons: 0, detail: 1 }));
    return true;
  }

  /** Установка значения input так, чтобы React увидел изменение. */
  function setInputValue(input, value) {
    const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(input, String(value));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function pressEscape() {
    for (const type of ['keydown', 'keyup']) {
      document.dispatchEvent(new KeyboardEvent(type, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
    }
  }

  /** Короткий устойчивый CSS-селектор для элемента (для «пипетки»). */
  function buildSelector(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id && document.querySelectorAll(`#${CSS.escape(el.id)}`).length === 1) return `#${CSS.escape(el.id)}`;
    const parts = [];
    let node = el;
    for (let i = 0; node && node.nodeType === 1 && i < 5; i++) {
      let part = node.tagName.toLowerCase();
      const cls = (typeof node.className === 'string' ? node.className : '')
        .split(/\s+/)
        .filter((c) => c && !/^(is-|has-)?(active|selected|hover|focus)$/i.test(c) && !/^\d/.test(c))
        .slice(0, 2)
        .map((c) => '.' + CSS.escape(c))
        .join('');
      part += cls;
      parts.unshift(part);
      const sel = parts.join(' > ');
      try {
        if (document.querySelectorAll(sel).length && document.querySelector(sel) === el) return sel;
      } catch (_) {}
      node = node.parentElement;
    }
    return parts.join(' > ');
  }

  function rand(min, max) {
    return Math.floor(min + Math.random() * (max - min + 1));
  }

  Object.assign(SP, {
    sleep,
    norm,
    isVisible,
    isDisabled,
    waitFor,
    waitGone,
    ownText,
    textOf,
    findByText,
    findAllByText,
    looksClickable,
    realClick,
    setInputValue,
    pressEscape,
    buildSelector,
    rand,
  });
})();
