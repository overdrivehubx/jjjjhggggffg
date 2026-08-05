/* Основной цикл автовыставления. */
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
    isSelectAllActive,
    findPriceInput,
    findQuantityInput,
    findSubmit,
  } = SP;

  class Runner {
    constructor(hud) {
      this.hud = hud;
      this.running = false;
      this.settings = { ...SP.DEFAULTS };
      this.stats = { listed: 0, skipped: 0, failed: 0 };
      this.done = new Set(); // отпечатки обработанных/пропущенных карточек
      this.consecutiveErrors = 0;
    }

    log(msg, kind) {
      this.hud.log(msg, kind);
      try {
        chrome.runtime.sendMessage({ type: 'sp-log', msg, kind }).catch(() => {});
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
      this.hud.setRunning(true);
      this.pushStats();
      this.log(this.settings.dryRun ? 'Старт (ТЕСТОВЫЙ режим)' : 'Старт', 'ok');
      try {
        await this.loop();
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

    /** Следующая необработанная карточка. */
    nextCard() {
      const cards = findItemCards(this.settings);
      for (const c of cards) {
        const fp = fingerprint(c);
        if (this.done.has(fp)) continue;
        const skip = shouldSkipCard(c, this.settings);
        if (skip) {
          this.done.add(fp);
          this.stats.skipped++;
          this.log(`Пропуск (${skip})`);
          continue;
        }
        return { card: c, fp };
      }
      return null;
    }

    async loop() {
      const s = this.settings;
      let scrollTries = 0;

      while (this.running) {
        if (s.limit > 0 && this.stats.listed >= s.limit) {
          this.log(`Достигнут лимит: ${s.limit}`, 'ok');
          break;
        }

        // на случай зависшего окна с прошлой итерации
        if (modalOpen(s)) await this.closeModal();

        const next = this.nextCard();
        if (!next) {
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

        const total = this.stats.listed + this.stats.skipped + this.stats.failed + 1;
        this.status(`Предмет #${total}: ${SP.textOf(next.card).slice(0, 48) || 'без названия'}`);

        let ok = false;
        try {
          ok = await this.processCard(next.card);
        } catch (e) {
          this.log('Ошибка: ' + (e && e.message ? e.message : e), 'err');
          ok = false;
        }

        this.done.add(next.fp);
        if (ok) {
          this.consecutiveErrors = 0;
        } else {
          this.consecutiveErrors++;
          if (this.consecutiveErrors >= s.maxConsecutiveErrors) {
            this.log(`Авто-стоп: ${this.consecutiveErrors} ошибок подряд. Проверьте селекторы в настройках.`, 'err');
            break;
          }
        }
        this.pushStats();
        await sleep(rand(s.itemDelayMin, s.itemDelayMax));
      }
    }

    /** Обработка одного предмета. true — успех/осознанный пропуск. */
    async processCard(card) {
      const s = this.settings;

      realClick(card);
      const modal = await waitFor(() => findModal(s), { timeout: s.modalTimeout, abort: () => this.abort() });
      if (!modal) {
        this.stats.failed++;
        this.log('Не открылось окно предмета', 'err');
        return false;
      }
      await sleep(s.actionDelay);

      // 1. «Выбрать всё» — в окне, иначе на самой карточке
      const selectAll = findSelectAll(modal, s) || findSelectAll(card, s);
      if (selectAll) {
        if (isSelectAllActive(selectAll)) {
          this.log('«Выбрать всё» уже активно');
        } else {
          realClick(selectAll);
          this.log('Нажато «Выбрать всё»');
          await sleep(s.actionDelay);
        }
      } else if (s.setQuantityToMax) {
        // запасной вариант: поле количества → максимум
        const qty = findQuantityInput(modal);
        const max = qty && (qty.max || qty.getAttribute('data-max'));
        if (qty && max) {
          setInputValue(qty, max);
          this.log(`Количество → максимум (${max})`);
          await sleep(s.actionDelay);
        }
      }

      // 2. Цена: по умолчанию уже минимальная рыночная — ничего не трогаем
      if (s.clickMinPriceButton) {
        const minBtn = findByText(modal, s.minPriceTexts);
        if (minBtn) {
          realClick(minBtn);
          this.log('Нажата «минимальная цена»');
          await sleep(s.actionDelay);
        }
      }
      if (s.requirePrice) {
        const price = findPriceInput(modal, s);
        const val = price ? norm(price.value) : '';
        if (price && (!val || parseFloat(val.replace(',', '.')) <= 0)) {
          this.stats.failed++;
          this.log('Цена пустая — предмет пропущен', 'err');
          await this.closeModal();
          return false;
        }
      }

      // 3. Выставление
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

      // возможное окно подтверждения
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

      // ждём закрытия окна как признак успеха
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
      // клик мимо окна как последняя попытка
      if (modalOpen(s)) {
        document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 5, clientY: 5 }));
        await sleep(300);
      }
    }
  }

  SP.Runner = Runner;
})();
