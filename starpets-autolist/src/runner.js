/* Основной цикл автовыставления.
 *
 * Основной сценарий (flow = 'batch'), как на сайте:
 *   выделить N карточек → «Выставить» на странице → в окне нажать
 *   «Выбрать всё» у каждого предмета → «Выставить» ещё раз.
 *
 * flow = 'assist' — предметы выделяете вы руками, всё остальное жмёт расширение.
 * flow = 'single' — старый сценарий: клик по карточке открывает окно предмета.
 */
(() => {
  const SP = (window.__SP = window.__SP || {});
  const {
    sleep,
    rand,
    norm,
    isVisible,
    waitFor,
    waitGone,
    findByText,
    realClick,
    setInputValue,
    pressEscape,
    findModal,
    modalOpen,
    findItemCards,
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
  } = SP;

  class Runner {
    constructor(hud) {
      this.hud = hud;
      this.running = false;
      this.settings = { ...SP.DEFAULTS };
      this.stats = { listed: 0, skipped: 0, failed: 0 };
      this.done = new Set();
      this.consecutiveErrors = 0;
      this.clickStrategy = null; // какая стратегия клика сработала на этом сайте
      this.selectionDetectable = true; // умеем ли мы видеть, что карточка выделилась
    }

    log(msg, kind) {
      this.hud.log(msg, kind);
      try {
        const p = chrome.runtime.sendMessage({ type: 'sp-log', msg, kind });
        if (p && p.catch) p.catch(() => {});
      } catch (_) {}
    }

    status(s) {
      this.hud.setStatus(s);
    }

    pushStats() {
      this.hud.setStats(this.stats);
      SP.saveState({ running: this.running, ...this.stats });
    }

    async start() {
      if (this.running) return;
      this.settings = await SP.loadSettings();
      this.hud.setDryRun(this.settings.dryRun);
      this.running = true;
      this.consecutiveErrors = 0;
      this.clickStrategy = null;
      this.hud.setRunning(true);
      this.pushStats();
      const names = { batch: 'пакетный', assist: 'полуавтомат', single: 'по одному' };
      this.log(`Старт · режим: ${names[this.settings.flow] || this.settings.flow}${this.settings.dryRun ? ' · ТЕСТ' : ''}`, 'ok');
      try {
        if (this.settings.flow === 'single') await this.loopSingle();
        else await this.loopBatch();
      } catch (e) {
        this.log('Сбой: ' + (e && e.message ? e.message : e), 'err');
      }
      this.running = false;
      this.hud.setRunning(false);
      this.status('Остановлено');
      this.pushStats();
    }

    stop(reason) {
      if (!this.running) return;
      this.running = false;
      this.hud.setRunning(false);
      this.log('Стоп: ' + (reason || 'по запросу'));
      SP.saveState({ running: false });
    }

    abort() {
      return !this.running;
    }

    /** Свободные (ещё не обработанные) карточки. */
    freeCards() {
      const out = [];
      for (const c of findItemCards(this.settings)) {
        const fp = fingerprint(c);
        if (this.done.has(fp)) continue;
        const skip = shouldSkipCard(c, this.settings);
        if (skip) {
          this.done.add(fp);
          this.stats.skipped++;
          this.log(`Пропуск (${skip})`);
          continue;
        }
        out.push(c);
      }
      return out;
    }

    // ---------------------------------------------------------------- выделение

    /**
     * Кликнуть по карточке так, чтобы сайт её выделил.
     * Пробуем разные точки клика и запоминаем ту, которая сработала.
     */
    async selectCard(card, extraSignal) {
      const s = this.settings;
      if (isCardSelected(card)) return true;

      const targets = this.clickTargets(card).filter((t) => t.el && isVisible(t.el));
      if (!targets.length) return false;

      // Сайт не показывает выделение в разметке — кликаем один раз по
      // проверенной точке и не перебираем варианты (повторный клик снял бы выбор).
      if (!this.selectionDetectable) {
        const t = targets.find((x) => x.name === this.clickStrategy) || targets[0];
        realClick(t.el);
        await sleep(s.actionDelay);
        return true;
      }

      const verify = () => isCardSelected(card) || (extraSignal ? extraSignal() : false);
      const order = this.clickStrategy
        ? [targets.find((t) => t.name === this.clickStrategy), ...targets].filter(Boolean)
        : targets;

      for (const t of order) {
        realClick(t.el);
        if (await waitFor(verify, { timeout: s.selectVerifyTimeout, interval: 60, abort: () => this.abort() })) {
          this.rememberStrategy(t.name, card);
          return true;
        }
        // синтетический клик не сработал вообще — пробуем нативный по той же цели
        try {
          if (typeof t.el.click === 'function') t.el.click();
        } catch (_) {}
        if (await waitFor(verify, { timeout: s.selectVerifyTimeout, interval: 60, abort: () => this.abort() })) {
          this.rememberStrategy(t.name + ' (нативный клик)', card);
          this.nativeClick = true;
          return true;
        }
        if (this.clickStrategy === t.name) this.clickStrategy = null;
      }
      return false;
    }

    rememberStrategy(name, card) {
      if (this.clickStrategy !== name) {
        this.clickStrategy = name;
        this.log(`Выделение работает через: ${name}`);
      }
      // выделение сработало, но в разметке его не видно — дальше идём «вслепую»
      if (!isCardSelected(card) && this.selectionDetectable) {
        this.selectionDetectable = false;
        this.log('Выделение не отражается в разметке — ориентируюсь на кнопку «Выставить»');
      }
    }

    /** Возможные точки клика внутри карточки, от самой точной к самой общей. */
    clickTargets(card) {
      const s = this.settings;
      const list = [];
      if (s.cardSelectSelector) list.push({ name: 'селектор из настроек', el: SP.queryIn(card, s.cardSelectSelector) });
      const box = card.querySelector('input[type="checkbox"],input[type="radio"]');
      if (box) list.push({ name: 'чекбокс', el: box });
      const label = card.querySelector('label');
      if (label) list.push({ name: 'label', el: label });
      // элемент, который реально лежит под курсором в центре карточки
      const r = card.getBoundingClientRect();
      const top = document.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2));
      if (top && card.contains(top)) list.push({ name: 'центр карточки', el: top });
      list.push({ name: 'карточка', el: card });
      const img = card.querySelector('img');
      if (img) list.push({ name: 'картинка', el: img });
      return list;
    }

    /** Снять выделение с карточек (после неудачной попытки). */
    async deselect(cards) {
      for (const c of cards) {
        if (!isCardSelected(c)) continue;
        const t = this.clickTargets(c).find((x) => x.name === this.clickStrategy) || { el: c };
        realClick(t.el);
        await sleep(80);
      }
    }

    // ------------------------------------------------------------ пакетный цикл

    async loopBatch() {
      const s = this.settings;
      let scrollTries = 0;

      while (this.running) {
        if (s.limit > 0 && this.stats.listed >= s.limit) {
          this.log(`Достигнут лимит: ${s.limit}`, 'ok');
          break;
        }
        if (modalOpen(s)) await this.closeModal();

        let cards = this.freeCards();
        if (!cards.length) {
          if (s.autoScroll && scrollTries < s.maxScrollAttempts) {
            scrollTries++;
            this.status(`Подгружаю список (${scrollTries}/${s.maxScrollAttempts})…`);
            window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
            await sleep(s.scrollWait);
            continue;
          }
          this.log('Предметы закончились', 'ok');
          break;
        }
        scrollTries = 0;

        let want = s.batchSize > 0 ? s.batchSize : cards.length;
        if (s.limit > 0) want = Math.min(want, s.limit - this.stats.listed);

        const selected = s.flow === 'assist' ? await this.waitManualSelection(cards) : await this.selectBatch(cards, want);
        if (!this.running) break;
        if (!selected || !selected.length) {
          if (s.flow !== 'assist') this.reportSelectionFailure();
          break;
        }

        const ok = await this.listSelected(selected);
        for (const c of selected) this.done.add(fingerprint(c));

        if (ok) {
          this.consecutiveErrors = 0;
        } else {
          this.consecutiveErrors++;
          await this.deselect(selected);
          if (this.consecutiveErrors >= s.maxConsecutiveErrors) {
            this.log(`Авто-стоп: ${this.consecutiveErrors} неудачных партий подряд`, 'err');
            break;
          }
        }
        this.pushStats();
        await sleep(rand(s.itemDelayMin, s.itemDelayMax));
      }
    }

    /** Выделить до want карточек. Возвращает реально выделенные. */
    async selectBatch(cards, want) {
      const s = this.settings;
      const selected = [];
      this.status(`Выделяю предметы (0/${want})…`);

      // Появление кнопки «Выставить» — второй признак того, что выделение
      // прошло, даже если по классам карточки этого не видно.
      const bulkBefore = !!findBulkSubmit(s, cards);
      const bulkSignal = () => !bulkBefore && !!findBulkSubmit(s, cards);

      for (const card of cards) {
        if (!this.running || selected.length >= want) break;
        const ok = await this.selectCard(card, selected.length === 0 ? bulkSignal : null);
        if (ok) {
          selected.push(card);
          this.status(`Выделяю предметы (${selected.length}/${want})…`);
        } else {
          this.done.add(fingerprint(card));
          this.stats.failed++;
          if (!selected.length) return []; // не смогли выделить даже первую — дальше нет смысла
        }
        await sleep(s.selectDelay);
      }
      if (selected.length) this.log(`Выделено предметов: ${selected.length}`);
      return selected;
    }

    /** Полуавтомат: ждём, пока пользователь сам выделит предметы. */
    async waitManualSelection(cards) {
      const s = this.settings;
      this.status('Выделите предметы вручную — дальше нажму сам');
      this.log('Жду ручного выделения…');
      const got = await waitFor(
        () => {
          const sel = cards.filter(isCardSelected);
          if (sel.length) return sel;
          return findBulkSubmit(s, cards) ? cards.slice(0, s.batchSize || 10) : null;
        },
        { timeout: s.manualWaitTimeout, interval: 400, abort: () => this.abort() }
      );
      if (!got) {
        this.log('Не дождался выделения', 'err');
        return [];
      }
      await sleep(600); // дать дощёлкать остальные
      const sel = cards.filter(isCardSelected);
      const use = sel.length ? sel : got;
      this.log(`Беру выделенные предметы: ${use.length}`);
      return use;
    }

    reportSelectionFailure() {
      this.log('Не удалось выделить ни одного предмета.', 'err');
      this.log('Настройки → «Куда кликать на карточке» → «Указать» и ткните в место выделения.', 'err');
      this.log('Либо переключите режим на «Полуавтомат»: выделяете сами, остальное жму я.', 'err');
    }

    /** Открыть окно выставления для выделенных и подтвердить. */
    async listSelected(selected) {
      const s = this.settings;
      const n = selected.length;

      const bulk = await waitFor(() => findBulkSubmit(s, findItemCards(s)), { timeout: 4000, interval: 150, abort: () => this.abort() });
      if (!bulk) {
        this.stats.failed += n;
        this.log('Не найдена кнопка «Выставить» на странице', 'err');
        return false;
      }
      this.status(`Открываю окно выставления (${n} шт.)…`);
      realClick(bulk);

      const modal = await waitFor(() => findModal(s), { timeout: s.modalTimeout, abort: () => this.abort() });
      if (!modal) {
        this.stats.failed += n;
        this.log('Окно выставления не открылось', 'err');
        return false;
      }
      await sleep(s.actionDelay);

      const clicked = await this.clickAllSelectAll(modal);
      if (clicked) this.log(`Нажато «Выбрать всё»: ${clicked} раз`);

      if (!(await this.priceOk(modal))) {
        this.stats.failed += n;
        await this.closeModal();
        return false;
      }

      const submit = findModalSubmit(modal, s);
      if (!submit) {
        this.stats.failed += n;
        this.log('В окне не найдена кнопка подтверждения', 'err');
        await this.closeModal();
        return false;
      }

      if (s.dryRun) {
        this.stats.skipped += n;
        this.log(`ТЕСТ: всё найдено, подтверждение пропущено (${n} шт.)`);
        await this.closeModal();
        return true;
      }

      realClick(submit);
      await sleep(s.actionDelay);
      await this.confirmIfAsked();

      const closed = await waitGone(() => modalOpen(s), { timeout: s.modalTimeout, abort: () => this.abort() });
      if (!closed) {
        this.stats.failed += n;
        this.log('Окно не закрылось — партия, возможно, не выставлена', 'err');
        await this.closeModal();
        return false;
      }

      this.stats.listed += n;
      this.log(`Выставлено ${n} шт. (всего: ${this.stats.listed})`, 'ok');
      return true;
    }

    /**
     * Нажать «Выбрать всё» у всех предметов в окне.
     * Каждый элемент жмём один раз — повторный клик снял бы выделение.
     */
    async clickAllSelectAll(modal) {
      const s = this.settings;
      const used = new Set();
      let clicked = 0;

      for (let pass = 0; pass < s.selectAllPasses && this.running; pass++) {
        const els = findAllSelectAll(modal, s).filter((el) => !used.has(el) && !isSelectAllActive(el));
        if (!els.length) break;
        for (const el of els) {
          if (!this.running) break;
          used.add(el);
          realClick(el);
          clicked++;
          await sleep(s.actionDelay);
        }
      }

      if (!clicked && s.setQuantityToMax) {
        // запасной вариант: поля количества → максимум
        for (const qty of modal.querySelectorAll('input')) {
          const max = qty.max || qty.getAttribute('data-max');
          if (!isVisible(qty) || !max) continue;
          const hint = norm((qty.name || '') + ' ' + (qty.placeholder || ''));
          if (!/кол|quantity|qty|amount|штук/.test(hint) && qty.type !== 'number') continue;
          setInputValue(qty, max);
          clicked++;
          await sleep(s.actionDelay);
        }
        if (clicked) this.log(`Количество → максимум (${clicked} полей)`);
      }
      return clicked;
    }

    /** Проверка, что цены проставлены (защита от продажи за 0). */
    async priceOk(modal) {
      const s = this.settings;
      if (s.clickMinPriceButton) {
        const minBtn = findByText(modal, s.minPriceTexts);
        if (minBtn) {
          realClick(minBtn);
          this.log('Нажата «минимальная цена»');
          await sleep(s.actionDelay);
        }
      }
      if (!s.requirePrice) return true;
      const inputs = findAllPriceInputs(modal);
      const empty = inputs.filter((i) => {
        const v = norm(i.value);
        return !v || parseFloat(v.replace(',', '.')) <= 0;
      });
      if (empty.length) {
        this.log(`Пустая цена (${empty.length} поле/полей) — партия пропущена`, 'err');
        return false;
      }
      return true;
    }

    async confirmIfAsked() {
      const s = this.settings;
      const confirm = await waitFor(
        () => {
          const m = findModal(s) || document.body;
          return findByText(m, s.confirmTexts, { exact: true });
        },
        { timeout: 1200, interval: 150, abort: () => this.abort() }
      );
      if (confirm) {
        realClick(confirm);
        this.log('Подтверждено');
        await sleep(s.actionDelay);
      }
    }

    // ------------------------------------------------- старый цикл «по одному»

    async loopSingle() {
      const s = this.settings;
      let scrollTries = 0;

      while (this.running) {
        if (s.limit > 0 && this.stats.listed >= s.limit) {
          this.log(`Достигнут лимит: ${s.limit}`, 'ok');
          break;
        }
        if (modalOpen(s)) await this.closeModal();

        const card = this.freeCards()[0];
        if (!card) {
          if (s.autoScroll && scrollTries < s.maxScrollAttempts) {
            scrollTries++;
            this.status(`Подгружаю список (${scrollTries}/${s.maxScrollAttempts})…`);
            window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
            await sleep(s.scrollWait);
            continue;
          }
          this.log('Предметы закончились', 'ok');
          break;
        }
        scrollTries = 0;
        this.status(`Предмет: ${SP.textOf(card).slice(0, 48) || 'без названия'}`);

        let ok = false;
        try {
          ok = await this.processCard(card);
        } catch (e) {
          this.log('Ошибка: ' + (e && e.message ? e.message : e), 'err');
        }
        this.done.add(fingerprint(card));

        if (ok) this.consecutiveErrors = 0;
        else if (++this.consecutiveErrors >= s.maxConsecutiveErrors) {
          this.log(`Авто-стоп: ${this.consecutiveErrors} ошибок подряд`, 'err');
          break;
        }
        this.pushStats();
        await sleep(rand(s.itemDelayMin, s.itemDelayMax));
      }
    }

    async processCard(card) {
      const s = this.settings;
      realClick(card);
      const modal = await waitFor(() => findModal(s), { timeout: s.modalTimeout, abort: () => this.abort() });
      if (!modal) {
        this.stats.failed++;
        this.log('Не открылось окно предмета — возможно, нужен пакетный режим', 'err');
        return false;
      }
      await sleep(s.actionDelay);

      const selectAll = findSelectAll(modal, s) || findSelectAll(card, s);
      if (selectAll && !isSelectAllActive(selectAll)) {
        realClick(selectAll);
        this.log('Нажато «Выбрать всё»');
        await sleep(s.actionDelay);
      } else if (!selectAll && s.setQuantityToMax) {
        const qty = findQuantityInput(modal);
        const max = qty && (qty.max || qty.getAttribute('data-max'));
        if (qty && max) {
          setInputValue(qty, max);
          this.log(`Количество → максимум (${max})`);
          await sleep(s.actionDelay);
        }
      }

      if (!(await this.priceOk(modal))) {
        this.stats.failed++;
        await this.closeModal();
        return false;
      }

      const submit = findSubmit(modal, s);
      if (!submit) {
        this.stats.failed++;
        this.log('Не найдена кнопка выставления', 'err');
        await this.closeModal();
        return false;
      }
      if (s.dryRun) {
        this.stats.skipped++;
        this.log('ТЕСТ: кнопка выставления найдена, клик пропущен');
        await this.closeModal();
        return true;
      }

      realClick(submit);
      await sleep(s.actionDelay);
      await this.confirmIfAsked();

      const closed = await waitGone(() => modalOpen(s), { timeout: s.modalTimeout, abort: () => this.abort() });
      if (!closed) {
        this.stats.failed++;
        this.log('Окно не закрылось — предмет, возможно, не выставлен', 'err');
        await this.closeModal();
        return false;
      }
      this.stats.listed++;
      this.log(`Выставлено (всего: ${this.stats.listed})`, 'ok');
      return true;
    }

    async closeModal() {
      const s = this.settings;
      const modal = findModal(s);
      if (modal) {
        const close =
          findByText(modal, s.closeTexts) ||
          [...modal.querySelectorAll('button,[role="button"],svg,span')].find(
            (el) => isVisible(el) && /^(×|✕|x|✖)$/.test(SP.ownText(el))
          );
        if (close) realClick(close);
      }
      pressEscape();
      await waitGone(() => modalOpen(s), { timeout: 2500, interval: 150 });
      if (modalOpen(s)) {
        document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 5, clientY: 5 }));
        await sleep(300);
      }
    }
  }

  SP.Runner = Runner;
})();
