// Native model-menu decoration (favorites, hidden models, custom order, per-model Ctrl+Alt shortcuts) and the
// effort slider are adapted from L245T/antigravity-plugin common/model-ui.js, common/model-controls.js,
// common/model-controls.cjs and common/shortcuts.js (0BSD, Copyright (c) 2026 Antigravity Plugin contributors).
// The periodic-table view, element table and default list prices are adapted from lyufeng000/Antigravity-Mods
// agy-periodic-model (MIT, Copyright (c) 2026 lyufeng000). Upstream patches the client bundle and reads quota and
// pricing from the main process; this port only reads the rendered menu and drives native rows, so it has no
// weekly-quota pies and the prices are a static list-price table.
globalThis.__ptmodPlus.define('model-manager', ctx => {
  const P = 'ptmod-plus-model-manager';
  const cls = (...names) => names.filter(Boolean).map(n => `${P}-${n}`).join(' ');
  const ATTR = {
    key: 'data-ptmod-plus-mm-key',
    hidden: 'data-ptmod-plus-mm-hidden',
    groups: 'data-ptmod-plus-mm-groups',
    off: 'data-ptmod-plus-mm-off'
  };
  const PANEL = '[data-testid=model-selector-panel]';
  const TRIGGER = '[data-testid=model-selector-trigger]';
  const HEADER = '[data-testid=model-selector-header]';
  const ITEMS = '[data-testid=model-selector-item],[data-testid=model-selector-effort-group],[data-testid=model-selector-orchestrator]';
  const GROUP = 'model-selector-effort-group';
  const ORCH = 'model-selector-orchestrator';
  const EFFORT_OPT = 'model-selector-effort-option';
  const ORCH_EFFORT_OPT = 'orchestrator-picker-effort';
  const MASTER_ROW = '[data-testid=orchestrator-picker-row]';
  const FOREIGN = ctx.foreignSelector;
  const EFFORT_RE = /^[a-z][a-z0-9_-]{0,31}$/;
  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const isMac = /mac/i.test(navigator.userAgentData?.platform || navigator.platform || '');

  const S = {
    pin: { 'zh-CN': '收藏', 'zh-TW': '收藏', en: 'Favorite' },
    unpin: { 'zh-CN': '取消收藏', 'zh-TW': '取消收藏', en: 'Unfavorite' },
    hide: { 'zh-CN': '隐藏 {model}', 'zh-TW': '隱藏 {model}', en: 'Hide {model}' },
    unhide: { 'zh-CN': '恢复 {model}', 'zh-TW': '恢復 {model}', en: 'Show {model}' },
    hiddenClosed: { 'zh-CN': '▸ 已隐藏（{n}）', 'zh-TW': '▸ 已隱藏（{n}）', en: '▸ Hidden ({n})' },
    hiddenOpen: { 'zh-CN': '▾ 已隐藏（{n}）', 'zh-TW': '▾ 已隱藏（{n}）', en: '▾ Hidden ({n})' },
    manage: { 'zh-CN': '管理', 'zh-TW': '管理', en: 'Manage' },
    periodic: { 'zh-CN': '周期表', 'zh-TW': '週期表', en: 'Periodic' },
    list: { 'zh-CN': '原生列表', 'zh-TW': '原生清單', en: 'List' },
    manageTitle: { 'zh-CN': '管理模型', 'zh-TW': '管理模型', en: 'Manage models' },
    manageHint: {
      'zh-CN': '收藏的模型排在最前，隐藏的模型收进「已隐藏」。箭头只在同一组内移动。快捷键只在当前窗口生效。',
      'zh-TW': '收藏的模型排在最前，隱藏的模型收進「已隱藏」。箭頭只在同一組內移動。快捷鍵只在目前視窗生效。',
      en: 'Favorites come first; hidden models move under "Hidden". Arrows move within a group. Shortcuts work in this window only.'
    },
    favorite: { 'zh-CN': '收藏', 'zh-TW': '收藏', en: 'Favorite' },
    hidden: { 'zh-CN': '隐藏', 'zh-TW': '隱藏', en: 'Hidden' },
    shortcut: { 'zh-CN': '{model} 的快捷键', 'zh-TW': '{model} 的快捷鍵', en: 'Shortcut for {model}' },
    noShortcut: { 'zh-CN': '无快捷键', 'zh-TW': '無快捷鍵', en: 'No shortcut' },
    reservedBy: { 'zh-CN': '（Powertools 已占用）', 'zh-TW': '（Powertools 已佔用）', en: ' (used by Powertools)' },
    up: { 'zh-CN': '上移 {model}', 'zh-TW': '上移 {model}', en: 'Move {model} up' },
    down: { 'zh-CN': '下移 {model}', 'zh-TW': '下移 {model}', en: 'Move {model} down' },
    reset: { 'zh-CN': '重置排序', 'zh-TW': '重設排序', en: 'Reset order' },
    done: { 'zh-CN': '完成', 'zh-TW': '完成', en: 'Done' },
    missing: { 'zh-CN': '{model}（当前不可用）', 'zh-TW': '{model}（目前無法使用）', en: '{model} (unavailable)' },
    unavailable: { 'zh-CN': '{model} 当前不可用', 'zh-TW': '{model} 目前無法使用', en: '{model} is unavailable' },
    saveFailed: { 'zh-CN': '模型偏好保存失败，请重试', 'zh-TW': '模型偏好儲存失敗，請重試', en: 'Could not save model preferences. Try again.' },
    effort: { 'zh-CN': '推理档位', 'zh-TW': '推理檔位', en: 'Effort' },
    orchestrator: { 'zh-CN': 'Orchestrator 主模型', 'zh-TW': 'Orchestrator 主模型', en: 'Orchestrator master' },
    kicker: { 'zh-CN': '模型元素周期表', 'zh-TW': '模型元素週期表', en: 'THE PERIODIC TABLE OF' },
    available: { 'zh-CN': '{n} 个可用', 'zh-TW': '{n} 個可用', en: '{n} available' },
    other: { 'zh-CN': '表外模型', 'zh-TW': '表外模型', en: 'Other models' },
    notReleased: { 'zh-CN': '{name}：暂无对应模型', 'zh-TW': '{name}：暫無對應模型', en: '{name}: no model yet' },
    price: { 'zh-CN': '≈ 输入 ${in} · 缓存 ${cache} · 输出 ${out} / 百万 tokens', 'zh-TW': '≈ 輸入 ${in} · 快取 ${cache} · 輸出 ${out} / 百萬 tokens', en: '≈ ${in} in · ${cache} cached · ${out} out per 1M tokens' },
    priceNote: { 'zh-CN': '静态公开单价估算，非实时账单', 'zh-TW': '靜態公開單價估算，非即時帳單', en: 'Static list-price estimate, not live billing' },
    hint: { 'zh-CN': '点击切换模型', 'zh-TW': '點擊切換模型', en: 'Click to switch model' }
  };
  const t = (key, vars) => ctx.t(S[key]).replace(/\{(\w+)\}/g, (_, k) => (vars && k in vars ? String(vars[k]) : ''));

  // [number, symbol, English, zh-CN, zh-TW, period, group]; 0 marks the lanthanide placeholder.
  const ELEMENTS = [
    [1, 'H', 'Hydrogen', '氢', '氫', 1, 1], [2, 'He', 'Helium', '氦', '氦', 1, 18],
    [3, 'Li', 'Lithium', '锂', '鋰', 2, 1], [4, 'Be', 'Beryllium', '铍', '鈹', 2, 2], [5, 'B', 'Boron', '硼', '硼', 2, 13],
    [6, 'C', 'Carbon', '碳', '碳', 2, 14], [7, 'N', 'Nitrogen', '氮', '氮', 2, 15], [8, 'O', 'Oxygen', '氧', '氧', 2, 16],
    [9, 'F', 'Fluorine', '氟', '氟', 2, 17], [10, 'Ne', 'Neon', '氖', '氖', 2, 18],
    [11, 'Na', 'Sodium', '钠', '鈉', 3, 1], [12, 'Mg', 'Magnesium', '镁', '鎂', 3, 2], [13, 'Al', 'Aluminum', '铝', '鋁', 3, 13],
    [14, 'Si', 'Silicon', '硅', '矽', 3, 14], [15, 'P', 'Phosphorus', '磷', '磷', 3, 15], [16, 'S', 'Sulfur', '硫', '硫', 3, 16],
    [17, 'Cl', 'Chlorine', '氯', '氯', 3, 17], [18, 'Ar', 'Argon', '氩', '氬', 3, 18],
    [19, 'K', 'Potassium', '钾', '鉀', 4, 1], [20, 'Ca', 'Calcium', '钙', '鈣', 4, 2], [21, 'Sc', 'Scandium', '钪', '鈧', 4, 3],
    [22, 'Ti', 'Titanium', '钛', '鈦', 4, 4], [23, 'V', 'Vanadium', '钒', '釩', 4, 5], [24, 'Cr', 'Chromium', '铬', '鉻', 4, 6],
    [25, 'Mn', 'Manganese', '锰', '錳', 4, 7], [26, 'Fe', 'Iron', '铁', '鐵', 4, 8], [27, 'Co', 'Cobalt', '钴', '鈷', 4, 9],
    [28, 'Ni', 'Nickel', '镍', '鎳', 4, 10], [29, 'Cu', 'Copper', '铜', '銅', 4, 11], [30, 'Zn', 'Zinc', '锌', '鋅', 4, 12],
    [31, 'Ga', 'Gallium', '镓', '鎵', 4, 13], [32, 'Ge', 'Germanium', '锗', '鍺', 4, 14], [33, 'As', 'Arsenic', '砷', '砷', 4, 15],
    [34, 'Se', 'Selenium', '硒', '硒', 4, 16], [35, 'Br', 'Bromine', '溴', '溴', 4, 17], [36, 'Kr', 'Krypton', '氪', '氪', 4, 18],
    [37, 'Rb', 'Rubidium', '铷', '銣', 5, 1], [38, 'Sr', 'Strontium', '锶', '鍶', 5, 2], [39, 'Y', 'Yttrium', '钇', '釔', 5, 3],
    [40, 'Zr', 'Zirconium', '锆', '鋯', 5, 4], [41, 'Nb', 'Niobium', '铌', '鈮', 5, 5], [42, 'Mo', 'Molybdenum', '钼', '鉬', 5, 6],
    [43, 'Tc', 'Technetium', '锝', '鎝', 5, 7], [44, 'Ru', 'Ruthenium', '钌', '釕', 5, 8], [45, 'Rh', 'Rhodium', '铑', '銠', 5, 9],
    [46, 'Pd', 'Palladium', '钯', '鈀', 5, 10], [47, 'Ag', 'Silver', '银', '銀', 5, 11], [48, 'Cd', 'Cadmium', '镉', '鎘', 5, 12],
    [49, 'In', 'Indium', '铟', '銦', 5, 13], [50, 'Sn', 'Tin', '锡', '錫', 5, 14], [51, 'Sb', 'Antimony', '锑', '銻', 5, 15],
    [52, 'Te', 'Tellurium', '碲', '碲', 5, 16], [53, 'I', 'Iodine', '碘', '碘', 5, 17], [54, 'Xe', 'Xenon', '氙', '氙', 5, 18],
    [55, 'Cs', 'Cesium', '铯', '銫', 6, 1], [56, 'Ba', 'Barium', '钡', '鋇', 6, 2], [0, '57-71', 'Lanthanides', '镧系', '鑭系', 6, 3],
    [72, 'Hf', 'Hafnium', '铪', '鉿', 6, 4], [73, 'Ta', 'Tantalum', '钽', '鉭', 6, 5], [74, 'W', 'Tungsten', '钨', '鎢', 6, 6],
    [75, 'Re', 'Rhenium', '铼', '錸', 6, 7], [76, 'Os', 'Osmium', '锇', '鋨', 6, 8], [77, 'Ir', 'Iridium', '铱', '銥', 6, 9],
    [78, 'Pt', 'Platinum', '铂', '鉑', 6, 10], [79, 'Au', 'Gold', '金', '金', 6, 11], [80, 'Hg', 'Mercury', '汞', '汞', 6, 12],
    [81, 'Tl', 'Thallium', '铊', '鉈', 6, 13], [82, 'Pb', 'Lead', '铅', '鉛', 6, 14], [83, 'Bi', 'Bismuth', '铋', '鉍', 6, 15],
    [84, 'Po', 'Polonium', '钋', '釙', 6, 16], [85, 'At', 'Astatine', '砹', '砈', 6, 17], [86, 'Rn', 'Radon', '氡', '氡', 6, 18]
  ];
  const BY_NAME = new Map(ELEMENTS.filter(e => e[0]).map(e => [e[2].toLowerCase(), e]));
  BY_NAME.set('aluminium', BY_NAME.get('aluminum'));
  BY_NAME.set('caesium', BY_NAME.get('cesium'));
  BY_NAME.set('sulphur', BY_NAME.get('sulfur'));
  const GEMINI4_RE = /^Gemini\s+4(?:\.\d+)?\s+([A-Za-z]+)\b/i;
  // USD per 1M tokens: [input, cache read, output]; defaults from agy-periodic-model.
  const PRICES = { neon: [2, 0.2, 12], carbon: [2, 0.2, 12], argon: [2, 0.2, 12], hydrogen: [0.5, 0.05, 3] };

  const elementFor = name => {
    const m = GEMINI4_RE.exec(name || '');
    return m ? BY_NAME.get(m[1].toLowerCase()) || null : null;
  };
  const priceFor = name => {
    const m = GEMINI4_RE.exec(name || '');
    return m ? PRICES[m[1].toLowerCase()] || null : null;
  };
  const elementName = e => (ctx.lang === 'zh-TW' ? e[4] : ctx.lang === 'zh-CN' ? e[3] : e[2]);
  const chordLabel = chord => (isMac ? chord.replace('Ctrl+Alt+', '⌃⌥') : chord);
  const orchKey = master => `Orchestrator › ${master}`;

  let prefs = { version: 1, models: {}, order: [], view: 'native', efforts: {}, known: [] };
  let reserved = new Set();
  let loaded = false;
  let alive = true;
  let showHidden = false;
  let viewFallback = false;
  let busy = 0;
  let timer = 0;
  let noticeTimer = 0;
  let hover = null;
  let lastSelection = '';
  let manageRoot = null;
  const masters = new Set();
  const origStyle = new Map();
  const probed = new WeakMap();
  const unsupported = new Set();

  const opts = () => ({ periodicView: true, effortSlider: true, showPrice: true, ...(ctx.options || {}) });
  const choice = name => prefs.models[name] || { favorite: false, hidden: false };
  const groupOf = name => (choice(name).hidden ? 2 : choice(name).favorite ? 0 : 1);
  const orderedNames = names => {
    const ranks = new Map((prefs.order || []).map((n, i) => [n, i]));
    return [...new Set(names)].sort((a, b) => groupOf(a) - groupOf(b) || (ranks.get(a) ?? ranks.size) - (ranks.get(b) ?? ranks.size));
  };
  const nameForShortcut = chord => Object.entries(prefs.models).find(([, m]) => m.shortcut === chord)?.[0];
  const isOurs = node => node?.nodeType === 1 && node.hasAttribute('data-ptmod-plus');
  const disabledRow = row => row.matches('[aria-disabled=true],[data-disabled],:disabled');
  const setAttr = (node, name, value) => { if (node && node.getAttribute(name) !== value) node.setAttribute(name, value); };
  const dropAttr = (node, name) => { if (node?.hasAttribute(name)) node.removeAttribute(name); };
  const mine = (tag, props, children) => ctx.mark(ctx.el(tag, props, children));
  const schedule = () => {
    if (timer || !alive) return;
    timer = setTimeout(() => { timer = 0; apply(); }, 16);
  };

  // Buttons inside native menu rows must not reach the row's own select handlers.
  function isolate(node, onClick) {
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup']) node.addEventListener(type, e => e.stopPropagation());
    node.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); onClick(e); });
    return node;
  }

  function until(read, ms = 1500) {
    return new Promise(resolve => {
      const start = Date.now();
      const step = () => {
        if (!alive) return resolve(null);
        let value = null;
        try { value = read(); } catch {}
        if (value) return resolve(value);
        if (Date.now() - start >= ms) return resolve(null);
        setTimeout(step, 25);
      };
      step();
    });
  }

  async function save(change) {
    try {
      const next = await ctx.call('update', change);
      if (alive && next && typeof next === 'object' && next.models) {
        prefs = next;
        schedule();
        paintManage();
      }
      return true;
    } catch {
      if (alive) notify(t('saveFailed'));
      return false;
    }
  }

  function notify(text) {
    let node = document.querySelector(`.${P}-notice`);
    if (!node) {
      node = ctx.root('notice');
      node.classList.add(`${P}-notice`);
      node.setAttribute('role', 'status');
    }
    node.textContent = text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => node.remove(), 3500);
  }

  // ---- native menu reading -------------------------------------------------

  function nameOf(label) {
    const d = label.dataset || {};
    if (d.modelLabel) return d.modelLabel.trim();
    if (d.modelBase) return d.modelBase.trim();
    if (d.testid === ORCH) return 'Orchestrator';
    const own = [...label.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
    return own || (label.textContent || '').trim();
  }

  function entries(panel) {
    const out = [];
    const rows = new Set();
    for (const label of panel.querySelectorAll(ITEMS)) {
      if (label.closest('[data-ptmod-plus]') || label.closest(PANEL) !== panel || label.closest(FOREIGN)) continue;
      const row = label.closest('[role=menuitem]');
      if (!row || rows.has(row) || !panel.contains(row) || row.closest(MASTER_ROW)) continue;
      const name = nameOf(label);
      if (!name || name.length > 200) continue;
      rows.add(row);
      out.push({ row, label, name, kind: label.dataset.testid });
    }
    return out;
  }

  function activeTrigger() {
    const all = [...document.querySelectorAll(TRIGGER)].filter(n => !n.closest(FOREIGN));
    return all.find(n => n.getAttribute('aria-expanded') === 'true') ||
      all.find(n => n.getClientRects().length && n.closest('.surface-composer-card')) ||
      all.find(n => n.getClientRects().length) || all[0] || null;
  }

  // Ported from model-controls.cjs selectionFor: the trigger label holds the model as text and the
  // current effort (or the Orchestrator master summary) in a child span.
  function selectionFor(trigger) {
    const label = [...trigger.children].find(n => n.tagName === 'SPAN' && !n.hasAttribute('data-icon') && !isOurs(n) && (n.textContent || '').trim());
    if (!label) return null;
    const suffix = [...label.children].find(n => n.tagName === 'SPAN' && !isOurs(n));
    const base = [...label.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
    if (!base) return null;
    const tail = (suffix?.textContent || '').trim();
    if (base === 'Orchestrator') return { base, orchestrator: true, summary: tail };
    return { base, effortLabel: tail.split(/\s+·\s+/)[0] || '' };
  }

  // Ported from model-controls.cjs optionsFor. Context-window submenus (rows with their own popup) keep
  // the native UI, so they yield no options.
  function optionsFor(menu, testId) {
    const options = [];
    const seen = new Set();
    for (const label of menu.querySelectorAll(`[data-testid=${testId}]`)) {
      const row = label.closest('[role=menuitemradio],[role=menuitem]');
      const value = label.dataset.effort;
      if (!row || row.closest('[role=menu]') !== menu || row.hasAttribute('aria-haspopup') || !EFFORT_RE.test(value || '') || seen.has(value)) return [];
      seen.add(value);
      if (disabledRow(row)) continue;
      options.push({ value, label: label.textContent.trim(), row, selected: row.getAttribute('aria-checked') === 'true' });
    }
    return options.length > 1 ? options : [];
  }

  function findSubmenu(row) {
    if (!row?.id) return null;
    return [...document.querySelectorAll('[role=menu]')].find(m => m.getAttribute('aria-labelledby') === row.id && !m.hasAttribute('data-closed')) || null;
  }

  function arrow(node, key) {
    const keyCode = key === 'ArrowRight' ? 39 : 37;
    for (const type of ['keydown', 'keyup']) node.dispatchEvent(new KeyboardEvent(type, { key, code: key, keyCode, bubbles: true }));
  }

  async function openSubmenu(row, ms = 2500) {
    if (!row?.isConnected || disabledRow(row)) return null;
    const existing = findSubmenu(row);
    if (existing) return existing;
    row.focus?.({ preventScroll: true });
    arrow(row, 'ArrowRight');
    return until(() => findSubmenu(row), ms);
  }

  async function closeSubmenu(menu) {
    if (!menu?.isConnected || menu.hasAttribute('data-closed')) return;
    const target = menu.querySelector('[role=menuitem],[role=menuitemradio]') || menu;
    target.focus?.({ preventScroll: true });
    arrow(target, 'ArrowLeft');
    await until(() => !menu.isConnected || menu.hasAttribute('data-closed'), 200);
  }

  function learn(key, options) {
    const list = options.map(({ value, label }) => ({ value, label: label || value }));
    if (list.length < 2) return;
    if (JSON.stringify(prefs.efforts?.[key] || null) === JSON.stringify(list)) return;
    prefs = { ...prefs, efforts: { ...prefs.efforts, [key]: list } };
    void save({ field: 'efforts', name: key, value: list });
  }

  function learnOpenMenus() {
    for (const menu of document.querySelectorAll('[role=menu][aria-labelledby]')) {
      if (menu.closest(FOREIGN)) continue;
      const owner = document.getElementById(menu.getAttribute('aria-labelledby'));
      if (!owner) continue;
      const group = owner.querySelector(`[data-testid=${GROUP}]`);
      if (group) {
        const options = optionsFor(menu, EFFORT_OPT);
        if (options.length) learn(nameOf(group), options);
        else if (menu.querySelector(`[data-testid=${EFFORT_OPT}]`)) unsupported.add(nameOf(group));
        continue;
      }
      if (owner.matches(`[data-testid=${ORCH}]`) || owner.querySelector(`[data-testid=${ORCH}]`)) {
        for (const row of menu.querySelectorAll(`${MASTER_ROW}[data-model-base]`)) masters.add(row.dataset.modelBase);
        continue;
      }
      if (owner.matches(`${MASTER_ROW}[data-model-base]`)) {
        masters.add(owner.dataset.modelBase);
        const options = optionsFor(menu, ORCH_EFFORT_OPT);
        if (options.length) learn(orchKey(owner.dataset.modelBase), options);
      }
    }
  }

  function knownMasters() {
    const out = new Set(masters);
    for (const key of Object.keys(prefs.efforts || {})) if (key.startsWith('Orchestrator › ')) out.add(key.slice(15));
    return [...out];
  }

  function parseSummary(summary) {
    const master = knownMasters().filter(m => summary === m || summary.startsWith(m + ' ')).sort((a, b) => b.length - a.length)[0];
    return master ? { master, effortLabel: summary.slice(master.length).trim() } : null;
  }

  // ---- driving the native menu ----------------------------------------------

  async function chooseEffort(row, value) {
    busy++;
    try {
      const menu = await openSubmenu(row);
      if (!menu) return false;
      const opt = (await until(() => optionsFor(menu, EFFORT_OPT).find(o => o.value === value), 800));
      if (!opt) { await closeSubmenu(menu); return false; }
      opt.row.click();
      return true;
    } finally {
      busy--;
      schedule();
    }
  }

  async function chooseMaster(orchRow, master, value) {
    busy++;
    try {
      const top = await openSubmenu(orchRow);
      if (!top) return false;
      const row = await until(() => [...top.querySelectorAll(`${MASTER_ROW}[data-model-base]`)].find(r => r.dataset.modelBase === master), 2000);
      if (!row) return false;
      if (value) {
        const sub = await openSubmenu(row);
        const opt = sub && await until(() => optionsFor(sub, ORCH_EFFORT_OPT).find(o => o.value === value), 1500);
        if (opt) { opt.row.click(); return true; }
      }
      if (!disabledRow(row)) row.click();
      return true;
    } finally {
      busy--;
      schedule();
    }
  }

  async function pick(entry) {
    const saved = choice(entry.name).effort;
    if (saved && entry.kind === GROUP && await chooseEffort(entry.row, saved)) return true;
    if (!entry.row.isConnected || disabledRow(entry.row)) return false;
    entry.row.click();
    return true;
  }

  async function selectByName(name) {
    const trigger = activeTrigger();
    if (!trigger) return;
    let openedHere = false;
    if (trigger.getAttribute('aria-expanded') !== 'true') {
      trigger.click();
      openedHere = true;
    }
    const entry = await until(() => {
      const panel = document.querySelector(PANEL);
      return panel && entries(panel).find(e => e.name === name);
    }, 1500);
    if (entry && !disabledRow(entry.row) && await pick(entry)) return;
    if (openedHere && trigger.getAttribute('aria-expanded') === 'true') trigger.click();
    notify(t('unavailable', { model: name }));
  }

  async function probe(panel, key, fn) {
    let done = probed.get(panel);
    if (!done) probed.set(panel, (done = new Set()));
    if (done.has(key) || busy) return;
    done.add(key);
    const prev = document.activeElement;
    busy++;
    try { await fn(); } catch {} finally {
      busy--;
      if (prev?.isConnected && prev !== document.body) prev.focus?.({ preventScroll: true });
      schedule();
    }
  }

  async function probeModel(row, base) {
    const menu = await openSubmenu(row);
    if (!menu) return;
    const options = await until(() => {
      const o = optionsFor(menu, EFFORT_OPT);
      return o.length ? o : null;
    }, 800);
    if (options) learn(base, options);
    else unsupported.add(base);
    await closeSubmenu(menu);
  }

  async function probeOrchestrator(orchRow, summary) {
    const top = await openSubmenu(orchRow);
    if (!top) return;
    const rows = await until(() => {
      const r = [...top.querySelectorAll(`${MASTER_ROW}[data-model-base]`)];
      return r.length ? r : null;
    }, 2000);
    if (!rows) { await closeSubmenu(top); return; }
    for (const r of rows) masters.add(r.dataset.modelBase);
    const parsed = parseSummary(summary);
    const row = parsed && rows.find(r => r.dataset.modelBase === parsed.master);
    if (row) {
      const sub = await openSubmenu(row);
      const options = sub && await until(() => {
        const o = optionsFor(sub, ORCH_EFFORT_OPT);
        return o.length ? o : null;
      }, 1500);
      if (options) learn(orchKey(parsed.master), options);
      if (sub) await closeSubmenu(sub);
    }
    await closeSubmenu(top);
  }

  // ---- decoration ------------------------------------------------------------

  function svgIcon(d) {
    return ctx.el('svg:svg', { width: '14', height: '14', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, [ctx.el('svg:path', { d })]);
  }

  function rowTools(entry) {
    const c = choice(entry.name);
    const sig = `${c.favorite}|${c.hidden}|${c.shortcut || ''}|${ctx.lang}`;
    let tools = [...entry.row.children].find(n => n.classList?.contains(`${P}-tools`));
    if (tools?.dataset.sig === sig) return;
    const next = mine('span', { class: cls('tools'), dataset: { sig } });
    if (c.shortcut) next.append(ctx.el('kbd', { class: cls('kbd'), title: c.shortcut, text: chordLabel(c.shortcut) }));
    const label = t(c.hidden ? 'unhide' : 'hide', { model: entry.name });
    next.append(isolate(ctx.el('button', {
      type: 'button', tabindex: '-1', class: cls('btn', 'eye'), title: label, 'aria-label': label
    }, [svgIcon(c.hidden ? 'm9 6-4 4 4 4M5 10h9a5 5 0 0 1 0 10h-3' : 'M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A11 11 0 0 1 12 5c7 0 10 7 10 7a18 18 0 0 1-3 4M6.5 6.5A20 20 0 0 0 2 12s3 7 10 7a12 12 0 0 0 5.5-1.5')]), () => save({ name: entry.name, field: 'hidden', value: !choice(entry.name).hidden })));
    next.append(isolate(ctx.el('button', {
      type: 'button', tabindex: '-1', class: cls('btn', 'star'), 'aria-pressed': String(c.favorite),
      title: t(c.favorite ? 'unpin' : 'pin'), 'aria-label': t(c.favorite ? 'unpin' : 'pin'), text: c.favorite ? '★' : '☆'
    }), () => save({ name: entry.name, field: 'favorite', value: !choice(entry.name).favorite })));
    if (tools) tools.replaceWith(next);
    else entry.row.append(next);
  }

  function rememberStyle(row) {
    if (!origStyle.has(row)) origStyle.set(row, { attr: row.getAttribute('style'), order: row.style.order });
  }

  function decorate(panel, list) {
    const display = orderedNames(list.map(e => e.name));
    const n = display.length;
    let hiddenCount = 0;
    for (const e of list) {
      const c = choice(e.name);
      if (c.hidden) hiddenCount++;
      setAttr(e.row, ATTR.key, e.name);
      if (c.hidden && !showHidden) setAttr(e.row, ATTR.hidden, '');
      else dropAttr(e.row, ATTR.hidden);
      rememberStyle(e.row);
      const pos = display.indexOf(e.name);
      const order = String(c.hidden ? pos + 2 : pos - n);
      if (e.row.style.order !== order) e.row.style.order = order;
      if (e.row.parentElement) setAttr(e.row.parentElement, ATTR.groups, '');
      rowTools(e);
    }
    const parent = list[0].row.parentElement;
    let more = parent && [...parent.children].find(c => c.classList?.contains(`${P}-more`));
    if (!hiddenCount) { more?.remove(); return; }
    const text = t(showHidden ? 'hiddenOpen' : 'hiddenClosed', { n: hiddenCount });
    if (!more) {
      more = isolate(mine('button', { type: 'button', class: cls('more'), style: { order: '1' } }), () => { showHidden = !showHidden; schedule(); });
      parent.append(more);
    }
    if (more.textContent !== text) more.textContent = text;
    setAttr(more, 'aria-expanded', String(showHidden));
  }

  function viewButtons(where) {
    const out = [isolate(ctx.el('button', { type: 'button', class: cls('link', 'manage-open'), text: t('manage') }), openManage)];
    if (opts().periodicView) {
      const periodic = currentView() === 'periodic';
      out.push(isolate(ctx.el('button', {
        type: 'button', class: cls('link', 'view-toggle'), 'aria-pressed': String(periodic), dataset: { where },
        text: periodic ? t('list') : t('periodic')
      }), () => setView(periodic ? 'native' : 'periodic')));
    }
    return out;
  }

  function headerTools(panel) {
    const header = panel.querySelector(HEADER);
    const sig = `${ctx.lang}|${opts().periodicView}|${currentView()}`;
    const host = header || panel;
    let bar = [...host.children].find(c => c.classList?.contains(`${P}-head`));
    if (bar?.dataset.sig === sig) return;
    const next = mine('span', { class: cls('head', header ? '' : 'head-bar'), dataset: { sig } }, viewButtons('head'));
    if (bar) bar.replaceWith(next);
    else if (header) header.append(next);
    else panel.prepend(next);
  }

  // ---- periodic view -----------------------------------------------------------

  function currentView() {
    return opts().periodicView && !viewFallback ? prefs.view : 'native';
  }

  function setView(view) {
    prefs = { ...prefs, view };
    viewFallback = false;
    hover = null;
    schedule();
    setTimeout(() => { if (alive) window.dispatchEvent(new Event('resize')); }, 30);
    void save({ field: 'view', value: view });
  }

  function nativeNodes(panel, list) {
    const ours = [...panel.children].filter(c => c.classList?.contains(`${P}-more`) || c.classList?.contains(`${P}-head`));
    const holder = [...panel.children].find(c => !isOurs(c) && (c.querySelector(ITEMS) || c.querySelector(HEADER)));
    if (holder) return [holder, ...ours];
    const nodes = list.map(e => e.row);
    const header = panel.querySelector(HEADER);
    if (header) nodes.unshift(header);
    return [...nodes, ...ours];
  }

  function detailCard(list, selected) {
    const target = list.find(e => e.name === hover) || list.find(e => e.name === selected) || null;
    const el = target && elementFor(target.name);
    const card = ctx.el('div', { class: cls('card') });
    if (!target) {
      card.append(ctx.el('small', { text: t('hint') }));
      return card;
    }
    card.append(ctx.el('div', { class: cls('card-sym'), dataset: el ? { symbol: el[1] } : {} }, [
      ctx.el('span', { class: cls('card-num'), text: el ? String(el[0]) : '' }),
      ctx.el('span', { text: el ? el[1] : '·' })
    ]));
    const body = ctx.el('div', { class: cls('card-body') }, [
      ctx.el('strong', { text: target.name }),
      el ? ctx.el('small', { text: `${elementName(el)} · ${el[2]}` }) : null
    ]);
    const price = opts().showPrice && priceFor(target.name);
    if (price) {
      body.append(ctx.el('small', { class: cls('price'), title: t('priceNote'), text: t('price', { in: price[0], cache: price[1], out: price[2] }) }));
    }
    const c = choice(target.name);
    if (c.shortcut) body.append(ctx.el('small', {}, [ctx.el('kbd', { class: cls('kbd'), text: chordLabel(c.shortcut) })]));
    card.append(body);
    card.append(isolate(ctx.el('button', {
      type: 'button', class: cls('btn', 'star', 'card-star'), 'aria-pressed': String(c.favorite),
      title: t(c.favorite ? 'unpin' : 'pin'), 'aria-label': t(c.favorite ? 'unpin' : 'pin'), text: c.favorite ? '★' : '☆'
    }), () => save({ name: target.name, field: 'favorite', value: !c.favorite })));
    return card;
  }

  function buildPeriodic(list, selected) {
    const bySymbol = new Map();
    const others = [];
    for (const e of orderedNames(list.map(x => x.name)).map(n => list.find(x => x.name === n))) {
      const el = elementFor(e.name);
      if (el && !bySymbol.has(el[1])) bySymbol.set(el[1], e);
      else others.push(e);
    }
    if (!bySymbol.size) return null;
    const root = mine('div', { class: cls('periodic') });
    const title = ctx.el('span', { class: cls('bar-title'), text: t('available', { n: bySymbol.size }) });
    root.append(ctx.el('div', { class: cls('bar') }, [title, ...viewButtons('periodic')]));

    const grid = ctx.el('div', { class: cls('grid') }, [
      ctx.el('div', { class: cls('hero'), 'aria-hidden': 'true' }, [
        ctx.el('span', { class: cls('kicker'), text: t('kicker') }),
        ctx.el('span', { class: cls('hero-title'), text: 'Gemini 4' })
      ])
    ]);
    grid.addEventListener('pointerleave', () => { if (hover) { hover = null; refreshCard(root, list, selected); } });
    for (const el of ELEMENTS) {
      const entry = el[0] ? bySymbol.get(el[1]) : null;
      const c = entry ? choice(entry.name) : null;
      const cell = ctx.el('button', {
        type: 'button',
        class: cls('cell'),
        style: { gridRow: String(el[5]), gridColumn: String(el[6]) },
        dataset: { symbol: el[1], ...(entry ? { on: '' } : {}), ...(c?.hidden ? { muted: '' } : {}), ...(c?.favorite ? { fav: '' } : {}) },
        disabled: !entry,
        'aria-current': entry && entry.name === selected ? 'true' : null,
        'aria-label': entry ? `${entry.name} (${el[1]})` : t('notReleased', { name: elementName(el) }),
        title: entry ? entry.name : t('notReleased', { name: elementName(el) })
      }, [el[0] ? ctx.el('span', { class: cls('cell-num'), text: String(el[0]) }) : null, ctx.el('span', { class: cls('cell-sym'), text: el[0] ? el[1] : '*' })]);
      if (entry) {
        const show = () => { if (hover !== entry.name) { hover = entry.name; refreshCard(root, list, selected); } };
        cell.addEventListener('pointerenter', show);
        cell.addEventListener('focus', show);
        isolate(cell, () => { void pick(entry); });
      }
      grid.append(cell);
    }
    root.append(grid);
    root.append(detailCard(list, selected));

    const visibleOthers = others.filter(e => showHidden || !choice(e.name).hidden);
    const hiddenCount = list.filter(e => choice(e.name).hidden).length;
    if (visibleOthers.length || hiddenCount) {
      const chips = ctx.el('div', { class: cls('chips') });
      for (const e of visibleOthers) {
        const c = choice(e.name);
        chips.append(isolate(ctx.el('button', {
          type: 'button', class: cls('chip'), 'aria-pressed': String(e.name === selected),
          disabled: disabledRow(e.row), dataset: c.hidden ? { muted: '' } : {}, text: (c.favorite ? '★ ' : '') + e.name
        }), () => { void pick(e); }));
      }
      if (hiddenCount) {
        chips.append(isolate(ctx.el('button', { type: 'button', class: cls('chip', 'chip-more'), text: t(showHidden ? 'hiddenOpen' : 'hiddenClosed', { n: hiddenCount }) }), () => { showHidden = !showHidden; schedule(); }));
      }
      root.append(ctx.el('div', { class: cls('other') }, [ctx.el('small', { text: t('other') }), chips]));
    }
    return root;
  }

  function refreshCard(root, list, selected) {
    const card = root.querySelector(`.${P}-card`);
    if (card) card.replaceWith(detailCard(list, selected));
  }

  function clearPeriodic(panel) {
    for (const c of [...panel.children]) if (c.classList?.contains(`${P}-periodic`)) c.remove();
    for (const n of panel.querySelectorAll(`[${ATTR.off}]`)) n.removeAttribute(ATTR.off);
  }

  function syncPeriodic(panel, list, selected) {
    if (currentView() !== 'periodic') { clearPeriodic(panel); return; }
    let host = [...panel.children].find(c => c.classList?.contains(`${P}-periodic`));
    const sig = JSON.stringify([ctx.lang, selected, showHidden, opts().showPrice, list.map(e => [e.name, choice(e.name), disabledRow(e.row)])]);
    try {
      if (!host || host.dataset.sig !== sig) {
        const next = buildPeriodic(list, selected);
        if (!next) { clearPeriodic(panel); return; }
        next.dataset.sig = sig;
        if (host) host.replaceWith(next);
        else {
          const first = nativeNodes(panel, list).find(n => n.parentElement === panel);
          if (first) first.before(next);
          else panel.prepend(next);
        }
        host = next;
      }
      for (const n of nativeNodes(panel, list)) setAttr(n, ATTR.off, '');
    } catch (err) {
      ctx.log('periodic view failed, falling back to the native list', err);
      viewFallback = true;
      clearPeriodic(panel);
    }
  }

  // ---- effort slider -------------------------------------------------------------

  function zone({ title, current, options, activeIndex, onCommit, extra }) {
    const wrap = ctx.el('div', { class: cls('zone') });
    const value = ctx.el('span', { class: cls('zone-value'), text: options[activeIndex]?.label || '—' });
    wrap.append(ctx.el('div', { class: cls('zone-head') }, [ctx.el('span', { text: title }), ctx.el('span', { class: cls('zone-model'), text: current }), value]));
    if (extra) wrap.append(extra);
    const range = ctx.el('input', {
      type: 'range', class: cls('range'), min: '0', max: String(options.length - 1), step: '1',
      value: String(Math.max(0, activeIndex)), 'aria-label': `${title}: ${current}`,
      'aria-valuetext': options[activeIndex]?.label || ''
    });
    let pointer = false;
    const preview = () => {
      const o = options[Number(range.value)];
      value.textContent = o?.label || '—';
      range.setAttribute('aria-valuetext', o?.label || '');
    };
    const commit = () => {
      const o = options[Number(range.value)];
      if (o && Number(range.value) !== activeIndex) onCommit(o);
    };
    range.addEventListener('pointerdown', e => { e.stopPropagation(); pointer = true; });
    range.addEventListener('input', preview);
    range.addEventListener('change', () => { if (pointer) { pointer = false; commit(); } });
    range.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); commit(); } else if (e.key === 'Escape') { range.value = String(Math.max(0, activeIndex)); preview(); }
    });
    wrap.append(range);
    const ticks = ctx.el('div', { class: cls('ticks') });
    options.forEach((o, i) => {
      ticks.append(isolate(ctx.el('button', { type: 'button', tabindex: '-1', class: cls('tick'), 'aria-pressed': String(i === activeIndex), text: o.label }), () => { if (i !== activeIndex) onCommit(o); }));
    });
    wrap.append(ticks);
    return wrap;
  }

  // The list can be inside a scroll wrapper. Search at the same depth we insert
  // into, and only reuse a live control whose handlers still target this row.
  const effortRows = new WeakMap();
  function effortSections(panel) {
    return [...panel.querySelectorAll(`.${P}-effort[data-ptmod-plus="${ctx.id}"]`)]
      .filter(node => node.closest(PANEL) === panel && !node.closest(FOREIGN));
  }

  function placeEffort(panel, row, sig, build) {
    const sections = effortSections(panel);
    const current = sections.find(node => effortRows.get(node) === row && node.dataset.sig === sig);
    for (const node of sections) if (node !== current) node.remove();
    if (current) return;
    const next = mine('div', { class: cls('effort'), dataset: { sig } });
    // Hover and press events would otherwise move the native menu highlight or close it.
    for (const type of ['keydown', 'pointerdown', 'mousedown', 'click', 'pointerover', 'pointermove', 'mouseover', 'mousemove']) {
      next.addEventListener(type, e => e.stopPropagation());
    }
    next.append(...build());
    effortRows.set(next, row);
    const groups = row.parentElement;
    if (groups && groups !== panel) groups.after(next);
    else panel.append(next);
  }

  function removeEffort(panel) {
    for (const node of effortSections(panel)) node.remove();
  }

  function activeIndexFor(options, label, saved) {
    const norm = s => String(s || '').trim().toLowerCase();
    let i = options.findIndex(o => norm(o.label) === norm(label));
    if (i < 0 && saved) i = options.findIndex(o => o.value === saved);
    return i;
  }

  function syncEffort(panel, list, sel) {
    if (!opts().effortSlider || !sel) { removeEffort(panel); return; }
    if (busy) return;
    if (sel.orchestrator) {
      const orch = list.find(e => e.kind === ORCH);
      if (!orch) { removeEffort(panel); return; }
      const parsed = parseSummary(sel.summary);
      const options = parsed && prefs.efforts[orchKey(parsed.master)];
      if (!options) {
        removeEffort(panel);
        void probe(panel, 'orch', () => probeOrchestrator(orch.row, sel.summary));
        return;
      }
      const list2 = knownMasters();
      const activeIndex = activeIndexFor(options, parsed.effortLabel);
      const sig = JSON.stringify(['orch', ctx.lang, parsed, options, list2]);
      placeEffort(panel, orch.row, sig, () => {
        const chips = ctx.el('div', { class: cls('chips') }, list2.map(m => isolate(ctx.el('button', {
          type: 'button', class: cls('chip'), 'aria-pressed': String(m === parsed.master), text: m
        }), () => {
          if (m === parsed.master) return;
          const same = (prefs.efforts[orchKey(m)] || []).find(o => o.label.toLowerCase() === parsed.effortLabel.toLowerCase());
          void chooseMaster(orch.row, m, same?.value);
        })));
        return [zone({
          title: t('orchestrator'), current: parsed.master, options, activeIndex, extra: list2.length > 1 ? chips : null,
          onCommit: o => { void chooseMaster(orch.row, parsed.master, o.value); }
        })];
      });
      return;
    }
    const entry = list.find(e => e.name === sel.base && e.kind === GROUP);
    if (!entry || unsupported.has(sel.base)) { removeEffort(panel); return; }
    const options = prefs.efforts[sel.base];
    if (!options) {
      removeEffort(panel);
      void probe(panel, `m:${sel.base}`, () => probeModel(entry.row, sel.base));
      return;
    }
    const activeIndex = activeIndexFor(options, sel.effortLabel, choice(sel.base).effort);
    const sig = JSON.stringify(['model', ctx.lang, sel, options]);
    placeEffort(panel, entry.row, sig, () => [zone({
      title: t('effort'), current: sel.base, options, activeIndex,
      onCommit: o => {
        void chooseEffort(entry.row, o.value).then(ok => { if (ok) void save({ name: sel.base, field: 'effort', value: o.value }); });
      }
    })]);
  }

  // Remember the effort the user last picked natively for each model.
  function trackSelection(sel) {
    if (!sel || sel.orchestrator) return;
    const key = `${sel.base}|${sel.effortLabel}`;
    if (key === lastSelection) return;
    lastSelection = key;
    const options = prefs.efforts[sel.base];
    const o = options && options.find(x => x.label.trim().toLowerCase() === sel.effortLabel.trim().toLowerCase());
    if (o && choice(sel.base).effort !== o.value) void save({ name: sel.base, field: 'effort', value: o.value });
  }

  function rememberKnown(list) {
    const names = [...new Set(list.map(e => e.name))].slice(0, 500);
    const merged = [...new Set([...names, ...(prefs.known || [])])].slice(0, 500);
    if (merged.length === (prefs.known || []).length && merged.every((n, i) => prefs.known[i] === n)) return;
    prefs = { ...prefs, known: merged };
    void save({ field: 'known', value: merged });
  }

  // ---- manage dialog -------------------------------------------------------------

  function openManage() {
    const trigger = document.querySelector(`${TRIGGER}[aria-expanded=true]`);
    if (trigger) trigger.click();
    if (!manageRoot) {
      manageRoot = ctx.root('manage');
      manageRoot.classList.add(`${P}-overlay`);
      manageRoot.addEventListener('pointerdown', e => { if (e.target === manageRoot) closeManage(); });
      manageRoot.addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeManage(); }
      });
    }
    paintManage(true);
  }

  function closeManage() {
    manageRoot?.remove();
    manageRoot = null;
    activeTrigger()?.focus?.();
  }

  function shortcutSelect(name) {
    const assigned = new Map(Object.entries(prefs.models).filter(([, m]) => m.shortcut).map(([n, m]) => [m.shortcut, n]));
    const current = choice(name).shortcut || '';
    const select = ctx.el('select', { class: cls('select'), 'aria-label': t('shortcut', { model: name }), title: t('shortcut', { model: name }) }, [
      ctx.el('option', { value: '', text: t('noShortcut') }),
      ...[...LETTERS].map(letter => {
        const chord = `Ctrl+Alt+${letter}`;
        const owner = assigned.get(chord);
        const taken = reserved.has(chord);
        return ctx.el('option', {
          value: chord, selected: chord === current, disabled: taken || (owner && owner !== name),
          text: chordLabel(chord) + (taken ? t('reservedBy') : owner && owner !== name ? ` · ${owner}` : '')
        });
      })
    ]);
    select.addEventListener('change', () => save({ name, field: 'shortcut', value: select.value || null }));
    return select;
  }

  function paintManage(focus = false) {
    if (!manageRoot) return;
    const names = orderedNames(prefs.known || []);
    const extra = Object.keys(prefs.models).filter(n => !names.includes(n));
    const rows = names.map((name, index) => {
      const c = choice(name);
      const move = (delta, key) => {
        const adjacent = names[index + delta];
        return isolate(ctx.el('button', {
          type: 'button', class: cls('move'), disabled: !adjacent || groupOf(adjacent) !== groupOf(name),
          'aria-label': t(key, { model: name }), title: t(key, { model: name }), text: delta < 0 ? '↑' : '↓'
        }), () => {
          const next = names.slice();
          [next[index], next[index + delta]] = [adjacent, name];
          void save({ field: 'order', value: next });
        });
      };
      const check = (field, key) => {
        const input = ctx.el('input', { type: 'checkbox', checked: c[field] });
        input.addEventListener('change', () => save({ name, field, value: input.checked }));
        return ctx.el('label', { class: cls('check', `check-${field}`) }, [input, ctx.el('span', { text: t(key) })]);
      };
      const el = elementFor(name);
      return ctx.el('div', { class: cls('mrow') }, [
        ctx.el('span', { class: cls('mname') }, [el ? ctx.el('span', { class: cls('msym'), dataset: { symbol: el[1] }, text: el[1] }) : null, ctx.el('span', { text: name })]),
        shortcutSelect(name),
        ctx.el('span', { class: cls('moves') }, [move(-1, 'up'), move(1, 'down')]),
        ctx.el('span', { class: cls('checks') }, [check('favorite', 'favorite'), check('hidden', 'hidden')])
      ]);
    });
    for (const name of extra) {
      rows.push(ctx.el('div', { class: cls('mrow') }, [ctx.el('span', { class: cls('mname'), text: t('missing', { model: name }) }), shortcutSelect(name)]));
    }
    const done = ctx.el('button', { type: 'button', class: cls('primary'), text: t('done') });
    done.addEventListener('click', closeManage);
    const reset = ctx.el('button', { type: 'button', class: cls('secondary'), disabled: !prefs.order?.length, text: t('reset') });
    reset.addEventListener('click', () => save({ field: 'order', value: [] }));
    const dialog = ctx.el('div', { class: cls('dialog'), role: 'dialog', 'aria-modal': 'true', 'aria-label': t('manageTitle'), tabindex: '-1' }, [
      ctx.el('h3', { text: t('manageTitle') }),
      ctx.el('p', { class: cls('muted'), text: t('manageHint') }),
      ctx.el('div', { class: cls('mlist') }, rows),
      ctx.el('footer', {}, [reset, done])
    ]);
    const prevFocus = document.activeElement;
    const focusKey = prevFocus && manageRoot.contains(prevFocus) ? [...manageRoot.querySelectorAll('button,input,select')].indexOf(prevFocus) : -1;
    manageRoot.replaceChildren(dialog);
    if (focusKey >= 0) [...manageRoot.querySelectorAll('button,input,select')][focusKey]?.focus();
    else if (focus) dialog.focus();
  }

  // ---- main loop ---------------------------------------------------------------

  function apply() {
    if (!alive || !loaded) return;
    for (const row of origStyle.keys()) if (!row.isConnected) origStyle.delete(row);
    learnOpenMenus();
    const trigger = activeTrigger();
    const sel = trigger ? selectionFor(trigger) : null;
    trackSelection(sel);
    for (const panel of document.querySelectorAll(PANEL)) {
      if (panel.closest(FOREIGN) || panel.closest('[data-ptmod-plus]')) continue;
      const list = entries(panel);
      if (!list.length) { removeEffort(panel); continue; }
      rememberKnown(list);
      decorate(panel, list);
      headerTools(panel);
      syncEffort(panel, list, sel);
      syncPeriodic(panel, list, sel?.orchestrator ? 'Orchestrator' : sel?.base || '');
    }
  }

  ctx.style(`
[${ATTR.groups}]{display:flex!important;flex-direction:column!important}
[${ATTR.hidden}],[${ATTR.off}]{display:none!important}
.${P}-tools{display:inline-flex;align-items:center;gap:2px;margin-left:auto;padding-left:6px;flex-shrink:0}
.${P}-btn{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;padding:0;border:0;border-radius:5px;background:none;color:var(--muted-foreground,#999);cursor:pointer;font-size:13px;line-height:1;opacity:0;pointer-events:none;transition:opacity .12s ease}
[${ATTR.key}]:is(:hover,:focus,:focus-within) .${P}-btn,.${P}-btn:focus-visible,.${P}-card .${P}-btn{opacity:1;pointer-events:auto}
.${P}-btn:hover{background:color-mix(in srgb,currentColor 12%,transparent)}
.${P}-star[aria-pressed=true]{opacity:1;pointer-events:auto;color:#e6b94b}
.${P}-kbd{font:500 10px/1 ui-monospace,SFMono-Regular,Menlo,monospace;padding:2px 4px;border-radius:4px;border:1px solid color-mix(in srgb,currentColor 22%,transparent);color:var(--muted-foreground,#999);white-space:nowrap}
.${P}-more{order:1;font:inherit;font-size:12px;text-align:left;padding:6px 8px;margin-top:4px;border:0;border-top:1px solid var(--border,rgba(127,127,127,.25));background:transparent;color:var(--muted-foreground,#999);cursor:pointer}
.${P}-head{display:inline-flex;align-items:center;gap:2px;margin-left:auto}
.${P}-head-bar{display:flex;justify-content:flex-end;padding:2px 4px}
.${P}-link{font:inherit;font-size:11.5px;border:0;background:transparent;color:var(--muted-foreground,#999);cursor:pointer;padding:2px 6px;border-radius:6px;white-space:nowrap}
.${P}-link:hover{background:color-mix(in srgb,currentColor 10%,transparent);color:var(--foreground,inherit)}
.${P}-effort{display:grid;gap:8px;padding:8px 10px;margin-bottom:4px;border-bottom:1px solid var(--border,rgba(127,127,127,.25))}
.${P}-zone{display:grid;gap:4px}
.${P}-zone-head{display:flex;align-items:baseline;gap:6px;font-size:11.5px;color:var(--muted-foreground,#999)}
.${P}-zone-model{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.${P}-zone-value{font-weight:600;color:var(--foreground,inherit)}
.${P}-range{width:100%;margin:0;accent-color:var(--primary,#4c8bf5)}
.${P}-ticks{display:flex;justify-content:space-between;gap:4px}
.${P}-tick{font:inherit;font-size:10.5px;padding:1px 4px;border:0;border-radius:4px;background:transparent;color:var(--muted-foreground,#999);cursor:pointer}
.${P}-tick[aria-pressed=true]{color:var(--foreground,inherit);font-weight:600}
.${P}-chips{display:flex;flex-wrap:wrap;gap:4px}
.${P}-chip{font:inherit;font-size:11.5px;padding:2px 8px;border-radius:999px;border:1px solid var(--border,rgba(127,127,127,.35));background:transparent;color:inherit;cursor:pointer}
.${P}-chip[aria-pressed=true]{background:color-mix(in srgb,var(--primary,#4c8bf5) 18%,transparent);border-color:color-mix(in srgb,var(--primary,#4c8bf5) 55%,transparent)}
.${P}-chip:disabled,.${P}-chip[data-muted]{opacity:.5}
.${P}-periodic{box-sizing:border-box;width:min(600px,calc(100vw - 40px));display:grid;gap:8px;padding:6px 8px 8px}
.${P}-bar{display:flex;align-items:center;gap:4px}
.${P}-bar-title{flex:1;font-size:11.5px;color:var(--muted-foreground,#999)}
.${P}-grid{display:grid;grid-template-columns:repeat(18,minmax(0,1fr));gap:2px;position:relative}
.${P}-hero{grid-row:1/4;grid-column:3/13;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none}
.${P}-kicker{font-size:8.5px;letter-spacing:.16em;color:var(--muted-foreground,#999)}
.${P}-hero-title{font-size:20px;font-weight:700;letter-spacing:-.01em}
.${P}-cell{--ptmod-mm-tone:#78bfff;aspect-ratio:1;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;padding:0;border-radius:4px;border:1px solid color-mix(in srgb,currentColor 7%,transparent);background:color-mix(in srgb,currentColor 3%,transparent);color:color-mix(in srgb,currentColor 32%,transparent);font:600 10px/1 system-ui,-apple-system,sans-serif;cursor:default;position:relative}
.${P}-cell-num{font-size:6.5px;font-weight:500;opacity:.75}
.${P}-cell[data-on]{color:var(--foreground,inherit);background:color-mix(in srgb,var(--ptmod-mm-tone) 18%,transparent);border-color:color-mix(in srgb,var(--ptmod-mm-tone) 55%,transparent);cursor:pointer}
.${P}-cell[data-on]:hover,.${P}-cell[data-on]:focus-visible{background:color-mix(in srgb,var(--ptmod-mm-tone) 32%,transparent)}
.${P}-cell[aria-current=true]{outline:2px solid var(--ptmod-mm-tone);outline-offset:1px}
.${P}-cell[data-muted]{opacity:.45}
.${P}-cell[data-fav]::after{content:"★";position:absolute;top:1px;right:2px;font-size:6px;color:#e6b94b}
${HEADER}:has(> .${P}-head){display:flex;align-items:center;gap:12px}
:is(.${P}-cell,.${P}-card-sym,.${P}-msym)[data-symbol=C]{--ptmod-mm-tone:#e4ae64}
:is(.${P}-cell,.${P}-card-sym,.${P}-msym)[data-symbol=Ne]{--ptmod-mm-tone:#50c5b4}
:is(.${P}-cell,.${P}-card-sym,.${P}-msym)[data-symbol=Ar]{--ptmod-mm-tone:#b796ee}
.${P}-card{display:flex;align-items:center;gap:10px;min-height:46px;padding:6px 8px;border-radius:8px;border:1px solid var(--border,rgba(127,127,127,.25))}
.${P}-card-sym{--ptmod-mm-tone:#78bfff;flex:none;width:38px;height:38px;border-radius:6px;display:flex;flex-direction:column;align-items:center;justify-content:center;font:700 15px/1 system-ui,sans-serif;background:color-mix(in srgb,var(--ptmod-mm-tone) 18%,transparent);border:1px solid color-mix(in srgb,var(--ptmod-mm-tone) 55%,transparent)}
.${P}-card-num{font-size:8px;font-weight:500;opacity:.75}
.${P}-card-body{flex:1;min-width:0;display:grid;gap:1px;font-size:12px}
.${P}-card small,.${P}-other small{color:var(--muted-foreground,#999);font-size:11px}
.${P}-other{display:grid;gap:4px}
.${P}-overlay{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;background:rgba(0,0,0,.45)}
.${P}-dialog{box-sizing:border-box;width:min(680px,calc(100vw - 40px));max-height:calc(100vh - 60px);overflow:auto;padding:20px 22px;border-radius:14px;border:1px solid var(--border,#444);background:var(--background,#1b1b1b);color:var(--foreground,#eee);font:13px/1.5 system-ui,-apple-system,sans-serif;outline:none}
.${P}-dialog h3{margin:0 0 4px;font-size:16px}
.${P}-muted{margin:0 0 10px;color:var(--muted-foreground,#aaa);font-size:12px}
.${P}-mrow{display:grid;grid-template-columns:minmax(0,1fr) auto auto auto;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--border,rgba(127,127,127,.25))}
.${P}-mname{display:flex;align-items:center;gap:8px;min-width:0;overflow-wrap:anywhere}
.${P}-msym{--ptmod-mm-tone:#78bfff;flex:none;display:inline-grid;place-items:center;width:22px;height:18px;border-radius:4px;font:600 10px/1 system-ui;background:color-mix(in srgb,var(--ptmod-mm-tone) 16%,transparent);border:1px solid color-mix(in srgb,var(--ptmod-mm-tone) 45%,transparent)}
.${P}-select{font:inherit;font-size:12px;height:26px;color:inherit;background:transparent;border:1px solid var(--border,#444);border-radius:7px;padding:0 4px}
.${P}-select option{color:#111}
.${P}-moves{display:inline-flex;gap:4px}
.${P}-move{width:26px;height:26px;padding:0;border:1px solid var(--border,#444);border-radius:50%;background:transparent;color:inherit;cursor:pointer}
.${P}-move:disabled,.${P}-secondary:disabled{opacity:.3;cursor:default}
.${P}-checks{display:inline-flex;gap:6px}
.${P}-check{display:inline-flex;align-items:center;gap:4px;font-size:12px;cursor:pointer}
.${P}-dialog footer{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}
.${P}-primary,.${P}-secondary{font:inherit;padding:4px 14px;border-radius:8px;border:1px solid var(--border,#444);background:transparent;color:inherit;cursor:pointer}
.${P}-primary{background:var(--foreground,#eee);color:var(--background,#111)}
.${P}-notice{position:fixed;left:50%;bottom:76px;transform:translateX(-50%);z-index:2147483000;padding:8px 14px;border-radius:10px;border:1px solid var(--border,#555);background:var(--card,#27272a);color:var(--foreground,#eee);font:13px system-ui,-apple-system,sans-serif}
@media(max-width:640px){.${P}-mrow{grid-template-columns:minmax(0,1fr) auto}}
`);

  ctx.observe(document.body, records => {
    const relevant = records.some(r => {
      if (r.type !== 'childList') return true;
      const nodes = [...r.addedNodes, ...r.removedNodes];
      return !nodes.length || !nodes.every(isOurs);
    });
    if (relevant) schedule();
  }, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['aria-expanded', 'aria-checked', 'data-closed'] });

  ctx.on(window, 'keydown', ev => {
    if (!loaded || !ev.ctrlKey || !ev.altKey || ev.metaKey || ev.shiftKey || ev.repeat) return;
    const m = /^Key([A-Z])$/.exec(ev.code || '');
    if (!m || ev.target?.closest?.(`.${P}-select`)) return;
    const chord = `Ctrl+Alt+${m[1]}`;
    if (reserved.has(chord)) return;
    const name = nameForShortcut(chord);
    if (!name) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    void selectByName(name);
  }, true);

  ctx.onEvent('reserved', next => {
    reserved = new Set(Array.isArray(next) ? next : []);
    schedule();
  });
  ctx.onEvent('prefs', next => {
    if (next && typeof next === 'object' && next.models) {
      prefs = next;
      schedule();
      paintManage();
    }
  });
  ctx.onOptions(() => schedule());

  ctx.cleanup(() => {
    alive = false;
    clearTimeout(timer);
    clearTimeout(noticeTimer);
    for (const [row, orig] of origStyle) {
      if (!row.isConnected) continue;
      row.style.order = orig.order;
      if (orig.attr === null && !row.style.cssText.trim()) row.removeAttribute('style');
    }
    origStyle.clear();
    for (const name of Object.values(ATTR)) for (const n of document.querySelectorAll(`[${name}]`)) n.removeAttribute(name);
    for (const n of document.querySelectorAll(`[data-ptmod-plus="${ctx.id}"]`)) n.remove();
  });

  ctx.call('load').then(res => {
    if (!alive) return;
    if (res?.prefs?.models) prefs = res.prefs;
    reserved = new Set(Array.isArray(res?.reserved) ? res.reserved : []);
  }).catch(err => ctx.log('load failed', err)).finally(() => {
    if (!alive) return;
    loaded = true;
    schedule();
  });
});
