/* Поиск карточек предметов, модального окна и управляющих элементов. */
(() => {
  const SP = (window.__SP = window.__SP || {});
  const { norm, isVisible, findByText, findAllByText, looksClickable, textOf } = SP;

  const MODAL_HINT = /(modal|dialog|popup|drawer|overlay|sheet)/i;

  /** Модальное окно предмета. */
  function findModal(settings) {
    if (settings.modalSelector) {
      const el = document.querySelector(settings.modalSelector);
      return el && isVisible(el) ? el : null;
    }
    const cands = [
      ...document.querySelectorAll('[role="dialog"],dialog[open],[aria-modal="true"]'),
      ...document.querySelectorAll('div,section,aside'),
    ];
    let best = null;
    let bestArea = Infinity;
    for (const el of cands) {
      if (!isVisible(el)) continue;
      const role = el.getAttribute('role');
      const cls = typeof el.className === 'string' ? el.className : '';
      const isDialogish = role === 'dialog' || el.tagName === 'DIALOG' || el.getAttribute('aria-modal') === 'true' || MODAL_HINT.test(cls);
      if (!isDialogish) continue;
      // окно должно содержать кнопку выставления — иначе это не то окно
      if (!findByText(el, settings.submitTexts)) continue;
      const r = el.getBoundingClientRect();
      const area = r.width * r.height;
      if (area < 4000) continue;
      // берём самый «узкий» подходящий контейнер
      if (area < bestArea) {
        bestArea = area;
        best = el;
      }
    }
    return best;
  }

  /** Есть ли на странице открытое окно предмета. */
  function modalOpen(settings) {
    return !!findModal(settings);
  }

  // Запомненный «класс» карточки: после первого удачного распознавания
  // сетку узнаём даже когда предметов осталось меньше порога кластеризации.
  let learnedKey = null;
  const forgetCards = () => (learnedKey = null);

  /**
   * Карточки предметов инвентаря.
   * Если селектор не задан — кластеризуем похожие элементы с картинкой.
   */
  function findItemCards(settings) {
    if (settings.itemSelector) {
      return [...document.querySelectorAll(settings.itemSelector)].filter(isVisible);
    }
    const modal = findModal(settings);
    const groups = new Map();

    for (const el of document.querySelectorAll('div,li,article,a,label')) {
      const cls = typeof el.className === 'string' ? el.className.trim() : '';
      if (!cls) continue;
      if (modal && modal.contains(el)) continue;
      if (!el.querySelector('img')) continue;
      // чекбокс выделения внутри карточки — это нормально,
      // а вот поля ввода/списки означают форму или окно, а не карточку
      if (el.querySelector('input:not([type="checkbox"]):not([type="radio"]),textarea,select')) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 60 || r.height < 60 || r.width > 520 || r.height > 520) continue;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') continue;
      const key = el.tagName + '|' + cls;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(el);
    }

    // уже знаем, как выглядит карточка — берём её, сколько бы штук ни осталось
    if (learnedKey && groups.has(learnedKey)) {
      return groups.get(learnedKey).filter(isVisible);
    }

    // Сначала ищем уверенную сетку (>=4 одинаковых карточки).
    // Если её нет — допускаем 2-3 карточки, но только когда они лежат
    // под одним родителем: это «хвост» инвентаря, а не случайные блоки.
    let best = [];
    let bestKey = null;
    for (const minCount of [4, 2]) {
      let bestScore = 0;
      for (const [key, els] of groups) {
        if (els.length < minCount) continue;
        const parents = new Map();
        for (const e of els) {
          const p = e.parentElement;
          parents.set(p, (parents.get(p) || 0) + 1);
        }
        const sameParent = Math.max(...parents.values());
        if (minCount === 2 && sameParent !== els.length) continue;
        const score = els.length + sameParent * 2;
        if (score > bestScore) {
          bestScore = score;
          best = els;
          bestKey = key;
        }
      }
      if (bestKey) break;
    }
    if (bestKey) learnedKey = bestKey;
    return best.filter(isVisible);
  }

  /** Отпечаток карточки, чтобы не обрабатывать её повторно. */
  function fingerprint(card) {
    const img = card.querySelector('img');
    const src = img ? (img.currentSrc || img.src || '').split('?')[0] : '';
    return (textOf(card) + '|' + src).slice(0, 300);
  }

  /** Карточку нужно пропустить (уже выставлена / не проходит фильтр). */
  function shouldSkipCard(card, settings) {
    const t = textOf(card);
    if (settings.nameFilter && !t.includes(norm(settings.nameFilter))) return 'не подходит под фильтр';
    for (const s of settings.skipTexts || []) {
      if (s && t.includes(norm(s))) return 'уже выставлен';
    }
    return null;
  }

  /**
   * Селекторы из «пипетки» строятся от документа (div.grid > div.card > span.check),
   * поэтому внутри карточки/окна ищем и по полному пути, и по последнему звену.
   */
  function queryIn(root, sel) {
    if (!sel || !root) return null;
    try {
      const el = root.querySelector(sel);
      if (el) return el;
    } catch (_) {}
    const last = sel.split('>').pop().trim();
    if (!last) return null;
    try {
      if (root.matches && root.matches(last)) return root;
      return root.querySelector(last);
    } catch (_) {
      return null;
    }
  }

  function queryAllIn(root, sel) {
    if (!sel || !root) return [];
    const out = new Set();
    const push = (list) => {
      for (const el of list) if (root === el || root.contains(el)) out.add(el);
    };
    try {
      push(root.querySelectorAll(sel));
      push(document.querySelectorAll(sel)); // полный путь от документа
    } catch (_) {}
    if (!out.size) {
      const last = sel.split('>').pop().trim();
      try {
        if (last) push(root.querySelectorAll(last));
      } catch (_) {}
    }
    return [...out];
  }

  /** Карточка выделена? (чекбокс, aria или класс вида card--selected / card_active) */
  function isCardSelected(card) {
    const box = card.querySelector('input[type="checkbox"],input[type="radio"]');
    if (box) return box.checked;
    if (card.getAttribute('aria-selected') === 'true' || card.getAttribute('aria-checked') === 'true') return true;
    const cls = norm(typeof card.className === 'string' ? card.className : '').replace(/[_-]+/g, ' ');
    if (/\b(is )?(selected|active|checked|chosen|picked)\b/.test(cls)) return true;
    // некоторые сайты вешают класс на внутреннюю обёртку
    const inner = card.firstElementChild;
    if (inner) {
      const icls = norm(typeof inner.className === 'string' ? inner.className : '').replace(/[_-]+/g, ' ');
      if (/\b(is )?(selected|active|checked|chosen|picked)\b/.test(icls)) return true;
    }
    return false;
  }

  /** По чему кликать, чтобы выделить карточку. */
  function cardClickTarget(card, settings) {
    if (settings.cardSelectSelector) {
      const el = queryIn(card, settings.cardSelectSelector);
      if (el && isVisible(el)) return el;
    }
    const box = card.querySelector('input[type="checkbox"]');
    if (box && isVisible(box)) return box;
    return card;
  }

  /**
   * Кнопка «Выставить» на самой странице (не в окне) — та, что открывает
   * окно выставления для выделенных предметов.
   */
  function findBulkSubmit(settings, cards) {
    if (settings.bulkSubmitSelector) {
      const el = document.querySelector(settings.bulkSubmitSelector);
      return el && isVisible(el) ? el : null;
    }
    const inCard = (el) => cards && cards.some((c) => c.contains(el));
    const hits = findAllByText(document.body, settings.submitTexts, { exclude: inCard }).filter(looksClickable);
    if (!hits.length) return null;
    // кнопка действия обычно внизу экрана, в панели с выбранными предметами
    hits.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
    return hits[0];
  }

  /** Кнопка подтверждения внутри окна (обычно нижняя). */
  function findModalSubmit(modal, settings) {
    if (settings.submitSelector) {
      const el = queryIn(modal, settings.submitSelector) || document.querySelector(settings.submitSelector);
      return el && isVisible(el) ? el : null;
    }
    const hits = findAllByText(modal, settings.submitTexts).filter(looksClickable);
    if (!hits.length) return findByText(modal, settings.submitTexts);
    hits.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
    return hits[0];
  }

  /** Все кнопки «Выбрать всё» в окне — по одной на предмет со стопкой. */
  function findAllSelectAll(root, settings) {
    if (settings.selectAllSelector) {
      return queryAllIn(root, settings.selectAllSelector).filter(isVisible);
    }
    const byText = findAllByText(root, settings.selectAllTexts);
    if (byText.length) return byText;
    return [...root.querySelectorAll('input[type="checkbox"]')].filter((box) => {
      if (!isVisible(box)) return false;
      const around = norm((box.closest('label') || box.parentElement || box).textContent);
      return settings.selectAllTexts.some((p) => around.includes(norm(p)));
    });
  }

  /** Все поля цены в окне. */
  function findAllPriceInputs(root) {
    return [...root.querySelectorAll('input')].filter((i) => {
      if (!isVisible(i)) return false;
      const label = i.closest('label');
      const hint = norm([i.name, i.placeholder, i.getAttribute('aria-label'), label && label.textContent].filter(Boolean).join(' '));
      return /цен|price|стоим/.test(hint) || i.type === 'number';
    });
  }

  /** Кнопка/чекбокс «выбрать всё». */
  function findSelectAll(root, settings) {
    if (settings.selectAllSelector) {
      const el = queryIn(root, settings.selectAllSelector) || document.querySelector(settings.selectAllSelector);
      return el && isVisible(el) ? el : null;
    }
    const byText = findByText(root, settings.selectAllTexts);
    if (byText) return byText;
    // чекбокс рядом с текстом «все»
    for (const box of root.querySelectorAll('input[type="checkbox"]')) {
      if (!isVisible(box)) continue;
      const around = norm((box.closest('label') || box.parentElement || box).textContent);
      if (settings.selectAllTexts.some((p) => around.includes(norm(p)))) return box;
    }
    return null;
  }

  /** Уже нажато? (чекбокс отмечен или у элемента активный класс) */
  function isSelectAllActive(el) {
    if (!el) return false;
    if (el.tagName === 'INPUT' && el.type === 'checkbox') return el.checked;
    if (el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-pressed') === 'true') return true;
    const cls = norm(typeof el.className === 'string' ? el.className : '');
    return /\b(active|checked|selected)\b/.test(cls);
  }

  /** Поле цены внутри окна. */
  function findPriceInput(root, settings) {
    if (settings.priceInputSelector) return queryIn(root, settings.priceInputSelector) || document.querySelector(settings.priceInputSelector);
    const inputs = [...root.querySelectorAll('input')].filter(isVisible);
    const priced = inputs.find((i) => {
      const label = i.id ? root.querySelector(`label[for="${CSS.escape(i.id)}"]`) : null;
      const hint = norm(
        [i.name, i.placeholder, i.getAttribute('aria-label'), i.closest('label') && i.closest('label').textContent, label && label.textContent]
          .filter(Boolean)
          .join(' ')
      );
      return /цен|price|стоим/.test(hint);
    });
    return priced || inputs.find((i) => i.type === 'number') || null;
  }

  /** Поле количества с максимумом. */
  function findQuantityInput(root) {
    const inputs = [...root.querySelectorAll('input')].filter(isVisible);
    return (
      inputs.find((i) => {
        const hint = norm((i.name || '') + ' ' + (i.placeholder || '') + ' ' + (i.getAttribute('aria-label') || ''));
        return /кол-во|количеств|quantity|qty|amount|штук/.test(hint);
      }) || null
    );
  }

  function findSubmit(root, settings) {
    if (settings.submitSelector) {
      const el = queryIn(root, settings.submitSelector) || document.querySelector(settings.submitSelector);
      return el && isVisible(el) ? el : null;
    }
    return findByText(root, settings.submitTexts);
  }

  Object.assign(SP, {
    findModal,
    modalOpen,
    findItemCards,
    forgetCards,
    fingerprint,
    shouldSkipCard,
    findSelectAll,
    findAllSelectAll,
    isSelectAllActive,
    findPriceInput,
    findAllPriceInputs,
    findQuantityInput,
    findSubmit,
    findModalSubmit,
    findBulkSubmit,
    isCardSelected,
    cardClickTarget,
    queryIn,
    queryAllIn,
  });
})();
