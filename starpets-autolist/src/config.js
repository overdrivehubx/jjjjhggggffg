/* Настройки по умолчанию + хранилище. */
(() => {
  const SP = (window.__SP = window.__SP || {});

  const DEFAULTS = {
    // --- сценарий ---
    // batch  — выделить N карточек → «Выставить» → «Выбрать всё» у каждого → «Выставить»
    // assist — предметы выделяете вы, остальное жмёт расширение
    // single — клик по карточке открывает окно предмета (старый сценарий)
    flow: 'batch',
    batchSize: 10, // сколько предметов выделять за раз
    selectDelay: 220, // пауза между выделением карточек
    selectVerifyTimeout: 700, // сколько ждать подтверждения выделения
    selectAllPasses: 4, // проходов по кнопкам «Выбрать всё» в окне
    manualWaitTimeout: 180000, // сколько ждать ручного выделения в полуавтомате

    // --- поведение ---
    dryRun: true, // тестовый прогон: всё кликает, но НЕ подтверждает выставление
    limit: 0, // 0 = без ограничения
    itemDelayMin: 700, // пауза между предметами, мс
    itemDelayMax: 1400,
    actionDelay: 320, // пауза между кликами внутри окна предмета
    modalTimeout: 9000, // сколько ждать открытия/закрытия окна
    maxConsecutiveErrors: 6, // авто-стоп после стольких ошибок подряд
    setQuantityToMax: true, // если нет «выбрать всё» — выставить максимум в поле количества
    clickMinPriceButton: false, // жать кнопку «мин. цена», если она есть
    requirePrice: true, // не выставлять, если поле цены пустое
    autoScroll: true, // подгружать список прокруткой
    maxScrollAttempts: 6,
    scrollWait: 1200,

    // --- фильтры ---
    nameFilter: '', // подстрока в названии карточки (пусто = все)
    skipTexts: ['на продаже', 'выставлен', 'выставлено', 'listed', 'on sale'],

    // --- селекторы (пусто = автоопределение) ---
    itemSelector: '',
    cardSelectSelector: '', // куда кликать внутри карточки, чтобы выделить
    modalSelector: '',
    selectAllSelector: '',
    submitSelector: '', // кнопка подтверждения в окне
    bulkSubmitSelector: '', // кнопка «Выставить» на странице
    priceInputSelector: '',

    // --- тексты кнопок ---
    selectAllTexts: ['выбрать все', 'выбрать всё', 'выделить все', 'выбрать всех', 'все', 'select all'],
    submitTexts: [
      'выставить на продажу',
      'выставить',
      'продать',
      'разместить',
      'sell',
      'list item',
      'list',
    ],
    confirmTexts: ['подтвердить', 'подтверждаю', 'да', 'ок', 'confirm', 'yes'],
    closeTexts: ['закрыть', 'отмена', 'close', 'cancel'],
    minPriceTexts: ['минимальная цена', 'мин. цена', 'минимальная', 'min price', 'lowest'],
    successTexts: ['успешно', 'выставлен', 'добавлен', 'success', 'listed'],
  };

  const KEY = 'sp_autolist_settings';
  const STATE_KEY = 'sp_autolist_state';

  async function loadSettings() {
    const got = await chrome.storage.local.get(KEY);
    return { ...DEFAULTS, ...(got[KEY] || {}) };
  }

  async function saveSettings(patch) {
    const cur = await loadSettings();
    const next = { ...cur, ...patch };
    await chrome.storage.local.set({ [KEY]: next });
    return next;
  }

  async function resetSettings() {
    await chrome.storage.local.remove(KEY);
    return { ...DEFAULTS };
  }

  async function loadState() {
    const got = await chrome.storage.local.get(STATE_KEY);
    return got[STATE_KEY] || { running: false, listed: 0, failed: 0, skipped: 0 };
  }

  async function saveState(patch) {
    const cur = await loadState();
    const next = { ...cur, ...patch };
    await chrome.storage.local.set({ [STATE_KEY]: next });
    return next;
  }

  Object.assign(SP, { DEFAULTS, KEY, STATE_KEY, loadSettings, saveSettings, resetSettings, loadState, saveState });
})();
