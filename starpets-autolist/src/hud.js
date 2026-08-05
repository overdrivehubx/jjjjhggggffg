/* Панель прогресса поверх страницы (Shadow DOM, чтобы стили сайта не мешали). */
(() => {
  const SP = (window.__SP = window.__SP || {});

  const CSS = `
  :host { all: initial; }
  .box {
    position: fixed; right: 16px; bottom: 16px; z-index: 2147483000;
    width: 300px; font: 12px/1.45 -apple-system, Segoe UI, Roboto, sans-serif;
    color: #e8ecf4; background: #171a21; border: 1px solid #2b3140;
    border-radius: 12px; box-shadow: 0 12px 32px rgba(0,0,0,.45); overflow: hidden;
  }
  .hdr { display:flex; align-items:center; gap:8px; padding:10px 12px; background:#1e2230; border-bottom:1px solid #2b3140; }
  .dot { width:8px; height:8px; border-radius:50%; background:#5b6478; flex:none; }
  .dot.on { background:#3ddc84; box-shadow:0 0 8px #3ddc84; }
  .ttl { font-weight:600; flex:1; }
  .min { cursor:pointer; opacity:.6; padding:0 4px; }
  .min:hover { opacity:1; }
  .body { padding:10px 12px; }
  .warn { margin:-2px 0 8px; padding:6px 8px; border-radius:8px; background:#3a2f10; color:#ffd479; border:1px solid #5c4a17; }
  .row { display:flex; gap:6px; margin-bottom:8px; }
  .stat { flex:1; background:#11141b; border:1px solid #262c39; border-radius:8px; padding:6px; text-align:center; }
  .stat b { display:block; font-size:15px; }
  .stat span { opacity:.6; font-size:10px; text-transform:uppercase; letter-spacing:.04em; }
  .status { margin-bottom:8px; opacity:.85; min-height:16px; word-break:break-word; }
  .log { max-height:120px; overflow:auto; background:#11141b; border:1px solid #262c39; border-radius:8px; padding:6px; font-size:11px; }
  .log div { padding:1px 0; border-bottom:1px solid #1b2029; }
  .log div:last-child { border-bottom:0; }
  .log .err { color:#ff8a80; }
  .log .ok { color:#8ce99a; }
  .opt { display:flex; align-items:center; gap:7px; margin-top:8px; cursor:pointer; user-select:none; }
  .opt input { width:15px; height:15px; accent-color:#ffd479; flex:none; margin:0; cursor:pointer; }
  .opt span { font-size:11px; }
  .btns { display:flex; gap:6px; margin-top:8px; }
  button { flex:1; cursor:pointer; border:0; border-radius:8px; padding:7px 8px; font-weight:600; font-size:12px; color:#0d1016; background:#3ddc84; }
  button.stop { background:#ff6b6b; color:#1a0c0c; }
  button.ghost { background:#2b3140; color:#e8ecf4; }
  .hidden { display:none; }
  `;

  class Hud {
    constructor() {
      this.host = document.createElement('div');
      this.host.id = 'sp-autolist-hud';
      const sh = this.host.attachShadow({ mode: 'open' });
      sh.innerHTML = `<style>${CSS}</style>
        <div class="box">
          <div class="hdr"><i class="dot"></i><span class="ttl">Starpets Auto-List</span><span class="min">—</span></div>
          <div class="body">
            <div class="warn hidden">Тестовый режим: предметы НЕ выставляются</div>
            <div class="row">
              <div class="stat"><b class="s-listed">0</b><span>выставлено</span></div>
              <div class="stat"><b class="s-skipped">0</b><span>пропущено</span></div>
              <div class="stat"><b class="s-failed">0</b><span>ошибок</span></div>
            </div>
            <div class="status">Ожидание</div>
            <div class="log"></div>
            <label class="opt"><input type="checkbox" class="dry" /><span>Тестовый режим (без выставления)</span></label>
            <div class="btns">
              <button class="start">Старт</button>
              <button class="stop hidden">Стоп</button>
            </div>
          </div>
        </div>`;
      this.sh = sh;
      this.$ = (s) => sh.querySelector(s);
      this.$('.min').onclick = () => this.$('.body').classList.toggle('hidden');
      this.$('.start').onclick = () => SP.runner && SP.runner.start();
      this.$('.stop').onclick = () => SP.runner && SP.runner.stop('остановлено вручную');
      this.$('.dry').onchange = (e) => this.onDryRunToggle(e.target.checked);
    }

    /** Переключение тестового режима прямо с панели. */
    async onDryRunToggle(on) {
      this.setDryRun(on);
      await SP.saveSettings({ dryRun: on });
      if (SP.runner) {
        SP.runner.settings.dryRun = on;
        this.log(on ? 'Тестовый режим включён' : 'Тестовый режим выключен — предметы будут выставляться', on ? '' : 'ok');
        if (SP.runner.running) this.log('Применится со следующей партии');
      }
    }

    mount() {
      if (!this.host.isConnected) (document.body || document.documentElement).appendChild(this.host);
      return this;
    }

    setRunning(on) {
      this.$('.dot').classList.toggle('on', !!on);
      this.$('.start').classList.toggle('hidden', !!on);
      this.$('.stop').classList.toggle('hidden', !on);
    }

    setDryRun(on) {
      this.$('.warn').classList.toggle('hidden', !on);
      this.$('.dry').checked = !!on;
    }

    setStats({ listed = 0, skipped = 0, failed = 0 }) {
      this.$('.s-listed').textContent = listed;
      this.$('.s-skipped').textContent = skipped;
      this.$('.s-failed').textContent = failed;
    }

    setStatus(text) {
      this.$('.status').textContent = text;
    }

    log(msg, kind = '') {
      const box = this.$('.log');
      const line = document.createElement('div');
      if (kind) line.className = kind;
      const t = new Date().toLocaleTimeString('ru-RU', { hour12: false });
      line.textContent = `${t}  ${msg}`;
      box.appendChild(line);
      while (box.children.length > 100) box.removeChild(box.firstChild);
      box.scrollTop = box.scrollHeight;
    }
  }

  SP.Hud = Hud;
})();
