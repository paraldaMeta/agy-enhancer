window.PlusPanels.register('model-manager', (host, api) => {
  const S = {
    title: { 'zh-CN': '模型偏好', 'zh-TW': '模型偏好', en: 'Model preferences' },
    hint: {
      'zh-CN': '在 Antigravity 里打开一次模型菜单后，这里会列出看到的模型。排序请在菜单的「管理」里调整。',
      'zh-TW': '在 Antigravity 裡打開一次模型選單後，這裡會列出看到的模型。排序請在選單的「管理」裡調整。',
      en: 'Open the model menu in Antigravity once and the models it lists appear here. Reorder them from Manage in the menu.'
    },
    model: { 'zh-CN': '模型', 'zh-TW': '模型', en: 'Model' },
    favorite: { 'zh-CN': '收藏', 'zh-TW': '收藏', en: 'Favorite' },
    hidden: { 'zh-CN': '隐藏', 'zh-TW': '隱藏', en: 'Hidden' },
    shortcut: { 'zh-CN': '快捷键', 'zh-TW': '快捷鍵', en: 'Shortcut' },
    effort: { 'zh-CN': '记住的档位', 'zh-TW': '記住的檔位', en: 'Remembered effort' },
    none: { 'zh-CN': '还没有记录到模型', 'zh-TW': '還沒有記錄到模型', en: 'No models seen yet' },
    reset: { 'zh-CN': '清空收藏、隐藏、排序和快捷键', 'zh-TW': '清除收藏、隱藏、排序和快捷鍵', en: 'Clear favorites, hidden, order and shortcuts' },
    refresh: { 'zh-CN': '刷新', 'zh-TW': '重新整理', en: 'Refresh' },
    reserved: { 'zh-CN': 'Powertools 已占用', 'zh-TW': 'Powertools 已佔用', en: 'used by Powertools' },
    prices: { 'zh-CN': '静态 API 单价（美元 / 百万 tokens，非实时账单）', 'zh-TW': '靜態 API 單價（美元 / 百萬 tokens，非即時帳單）', en: 'Static API list prices (USD per 1M tokens, not live billing)' },
    input: { 'zh-CN': '输入', 'zh-TW': '輸入', en: 'Input' },
    cache: { 'zh-CN': '缓存读取', 'zh-TW': '快取讀取', en: 'Cache read' },
    output: { 'zh-CN': '输出', 'zh-TW': '輸出', en: 'Output' }
  };
  const PRICES = [['Gemini 4 Neon', 2, 0.2, 12], ['Gemini 4 Carbon', 2, 0.2, 12], ['Gemini 4 Argon', 2, 0.2, 12], ['Gemini 4 Hydrogen', 0.5, 0.05, 3]];
  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const t = key => api.t(S[key]);
  const el = api.el;
  const root = el('div', { class: 'ptmod-plus-model-manager-panel' });
  host.append(root);

  let state = null;
  const status = el('p', { class: 'muted' });

  const update = body => api.post('/update', body).then(res => { state.prefs = res.prefs; render(); }).catch(err => { status.textContent = String(err.message || err); });

  function row(name) {
    const pref = state.prefs.models[name] || { favorite: false, hidden: false };
    const check = field => {
      const input = el('input', { type: 'checkbox', checked: pref[field] ? true : null });
      input.addEventListener('change', () => update({ name, field, value: input.checked }));
      return input;
    };
    const taken = new Map(Object.entries(state.prefs.models).filter(([, m]) => m.shortcut).map(([n, m]) => [m.shortcut, n]));
    const select = el('select', {}, [el('option', { value: '', text: '—' }), ...[...LETTERS].map(l => {
      const chord = `Ctrl+Alt+${l}`;
      const owner = taken.get(chord);
      const reserved = state.reserved.includes(chord);
      return el('option', {
        value: chord, selected: pref.shortcut === chord ? true : null, disabled: reserved || (owner && owner !== name) ? true : null,
        text: chord + (reserved ? ` (${t('reserved')})` : owner && owner !== name ? ` · ${owner}` : '')
      });
    })]);
    select.addEventListener('change', () => update({ name, field: 'shortcut', value: select.value || null }));
    const effort = pref.effort ? ((state.prefs.efforts[name] || []).find(o => o.value === pref.effort)?.label || pref.effort) : '—';
    return el('tr', {}, [el('td', { text: name }), el('td', {}, [check('favorite')]), el('td', {}, [check('hidden')]), el('td', {}, [select]), el('td', { text: effort })]);
  }

  function render() {
    root.replaceChildren();
    const names = [...new Set([...(state.prefs.known || []), ...Object.keys(state.prefs.models)])];
    root.append(el('h3', { text: t('title') }), el('p', { class: 'muted', text: t('hint') }));
    if (!names.length) root.append(el('p', { class: 'muted', text: t('none') }));
    else {
      root.append(el('table', {}, [
        el('thead', {}, [el('tr', {}, [t('model'), t('favorite'), t('hidden'), t('shortcut'), t('effort')].map(h => el('th', { text: h })))]),
        el('tbody', {}, names.map(row))
      ]));
    }
    const refresh = el('button', { type: 'button', text: t('refresh') });
    refresh.addEventListener('click', load);
    const reset = el('button', { type: 'button', text: t('reset') });
    reset.addEventListener('click', () => api.post('/reset').then(res => { state.prefs = res.prefs; render(); }));
    root.append(el('p', {}, [refresh, ' ', reset]), status);
    root.append(el('h3', { text: t('prices') }), el('table', {}, [
      el('thead', {}, [el('tr', {}, [t('model'), t('input'), t('cache'), t('output')].map(h => el('th', { text: h })))]),
      el('tbody', {}, PRICES.map(([n, i, c, o]) => el('tr', {}, [n, `$${i}`, `$${c}`, `$${o}`].map(v => el('td', { text: v })))))
    ]));
  }

  function load() {
    api.get('/prefs').then(res => { state = { prefs: res.prefs, reserved: res.reserved || [] }; render(); }).catch(err => { root.textContent = String(err.message || err); });
  }
  load();
});
