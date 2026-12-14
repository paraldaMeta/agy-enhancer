// The plugin: WebView may skip module scripts. Keep the classic entry scoped.
(() => {
'use strict';
const token = new URLSearchParams(location.search).get('token') || '';
const headers = token ? { 'x-sidecar-token': token, 'content-type': 'application/json' } : { 'content-type': 'application/json' };
let state = null;
let tab = 'modules';
const panels = new Map();
const loadedPanels = new Set();

const STR = {
  doctor: { 'zh-CN': '冲突检查', 'zh-TW': '衝突檢查', en: 'Run doctor' },
  modules: { 'zh-CN': '模块', 'zh-TW': '模組', en: 'Modules' },
  wave: { 'zh-CN': '第 {n} 批', 'zh-TW': '第 {n} 批', en: 'Wave {n}' },
  blocked: { 'zh-CN': '已挂起', 'zh-TW': '已掛起', en: 'Suspended' },
  enabled: { 'zh-CN': '已启用', 'zh-TW': '已啟用', en: 'Enabled' },
  idle: { 'zh-CN': '页面增强已休眠', 'zh-TW': '頁面增強已休眠', en: 'Page integration idle' },
  waiting: { 'zh-CN': '等待页面连接', 'zh-TW': '等待頁面連線', en: 'Waiting for page' },
  failed: { 'zh-CN': '启动失败', 'zh-TW': '啟動失敗', en: 'Start failed' },
  reason_runtime: { 'zh-CN': '缺少兼容的 {v}，请指定 PTMOD_PLUS_DART_NODE 后重载', 'zh-TW': '缺少相容的 {v}，請指定 PTMOD_PLUS_DART_NODE 後重載', en: 'Requires {v}. Set PTMOD_PLUS_DART_NODE and reload.' },
  reason_config: { 'zh-CN': '无法读取 {v}，已暂停', 'zh-TW': '無法讀取 {v}，已暫停', en: 'Paused because {v} is unreadable' },
  reason_module: { 'zh-CN': '与模块 {v} 互斥', 'zh-TW': '與模組 {v} 互斥', en: 'Conflicts with module {v}' },
  loadFailed: { 'zh-CN': '面板加载失败，点击标签重试', 'zh-TW': '面板載入失敗，點選標籤重試', en: 'Could not load this panel. Select the tab to retry.' },
  running: { 'zh-CN': '运行中', 'zh-TW': '執行中', en: 'Running' },
  noPort: { 'zh-CN': '未连接 Antigravity 调试端口', 'zh-TW': '未連線 Antigravity 除錯埠', en: 'Antigravity debug port not connected' },
  windows: { 'zh-CN': '已连接 {n} 个窗口', 'zh-TW': '已連線 {n} 個視窗', en: '{n} window(s) attached' },
  passive: { 'zh-CN': '另一个实例正在管理页面注入', 'zh-TW': '另一個實例正在管理頁面注入', en: 'Another instance owns page injection' },
  source: { 'zh-CN': '来源', 'zh-TW': '來源', en: 'Source' },
  reason_plugin: { 'zh-CN': '与已启用插件 {v} 重叠', 'zh-TW': '與已啟用外掛 {v} 重疊', en: 'Overlaps enabled plugin {v}' },
  'reason_powertools-native': { 'zh-CN': 'Powertools 已原生提供（{v}）', 'zh-TW': 'Powertools 已原生提供（{v}）', en: 'Powertools now provides this ({v})' },
  reason_hotkey: { 'zh-CN': '快捷键 {v} 已被 Powertools 占用', 'zh-TW': '快捷鍵 {v} 已被 Powertools 佔用', en: 'Hotkey {v} is used by Powertools' },
  reason_platform: { 'zh-CN': '当前系统不支持', 'zh-TW': '目前系統不支援', en: 'Not supported on this OS' }
};

const lang = () => state?.lang || 'en';
const t = (dict, vars = {}) => {
  const s = typeof dict === 'string' ? (STR[dict]?.[lang()] ?? STR[dict]?.en ?? dict) : (dict?.[lang()] ?? dict?.['zh-CN'] ?? dict?.en ?? '');
  return s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
};

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'text') node.textContent = v;
    else if (k === 'class') node.className = v;
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(children)) if (c !== null && c !== undefined && c !== false) node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return node;
}

async function api(path, body) {
  const res = await fetch(path, body === undefined ? { headers } : { method: 'POST', headers, body: JSON.stringify(body) });
  const json = await res.json();
  if (!json.ok) throw new Error(json.error || res.statusText);
  return json;
}

const panelApi = id => ({
  lang: lang(),
  t,
  el,
  get: sub => api(`/api/m/${id}${sub}`),
  post: (sub, body) => api(`/api/m/${id}${sub}`, body ?? {})
});

window.PlusPanels = {
  register(id, render) {
    panels.set(id, render);
    if (tab === id) renderContent();
  }
};

function optionInput(mod, key, spec) {
  const value = mod.values[key];
  const save = v => api(`/api/modules/${mod.id}`, { options: { [key]: v } }).then(refresh).catch(showError);
  if (spec.type === 'boolean') {
    return el('label', { class: 'switch' }, [el('input', { type: 'checkbox', checked: value ? true : null, on: { change: e => save(e.target.checked) } }), el('span')]);
  }
  if (spec.type === 'enum') {
    const sel = el('select', { on: { change: e => save(e.target.value) } }, spec.values.map(v => el('option', { value: v, selected: v === value ? true : null, text: spec.labels?.[v] ? t(spec.labels[v]) : v })));
    return sel;
  }
  if (spec.type === 'number') {
    return el('input', { type: 'number', value: String(value), min: spec.min, max: spec.max, step: spec.step || 1, on: { change: e => save(Number(e.target.value)) } });
  }
  if (spec.type === 'string[]') {
    return el('textarea', { rows: 3, on: { change: e => save(e.target.value.split('\n').map(s => s.trim()).filter(Boolean)) } }, [value.join('\n')]);
  }
  return el('input', { type: spec.secret ? 'password' : 'text', value, on: { change: e => save(e.target.value) } });
}

function moduleCard(mod) {
  const toggle = el('label', { class: 'switch' }, [
    el('input', { type: 'checkbox', checked: mod.enabled ? true : null, on: { change: e => api(`/api/modules/${mod.id}`, { enabled: e.target.checked }).then(refresh).catch(showError) } }),
    el('span')
  ]);
  const tags = [el('span', { class: 'tag', text: t('wave', { n: mod.wave }) })];
  if (mod.blocked) tags.push(el('span', { class: 'tag blocked', text: t('blocked') }));
  else if (mod.error) tags.push(el('span', { class: 'tag blocked', text: t('failed') }));
  else if (mod.effective) tags.push(el('span', { class: 'tag on', text: t(mod.status || 'enabled') }));
  const card = el('div', { class: 'card' }, [
    el('h3', {}, [el('span', { class: 'grow', text: t(mod.name) }), ...tags, toggle]),
    el('p', { class: 'muted', text: t(mod.summary) })
  ]);
  if (mod.error) card.append(el('p', { text: mod.error }));
  if (mod.blocked) {
    for (const r of mod.blocked) card.append(el('p', { class: 'muted', text: '⚠ ' + t(`reason_${r.code}`, { v: r.plugin || r.module || r.key || r.platform || '' }) }));
  }
  const optKeys = Object.keys(mod.options);
  if (mod.enabled && optKeys.length) {
    const grid = el('div', { class: 'options' });
    for (const key of optKeys) {
      const spec = mod.options[key];
      grid.append(el('label', { text: spec.label ? t(spec.label) : key }), optionInput(mod, key, spec));
    }
    card.append(grid);
  }
  card.append(el('div', { class: 'source muted' }, [t('source') + '：', ...mod.source.flatMap((s, i) => [i ? ' · ' : '', el('a', { href: s.repo, target: '_blank', rel: 'noreferrer', text: `${s.repo.replace('https://github.com/', '')} (${s.license})` })])]));
  return card;
}

function renderTabs() {
  const nav = document.getElementById('tabs');
  nav.replaceChildren();
  const add = (id, label) => nav.append(el('button', { type: 'button', 'aria-selected': String(tab === id), text: label, on: { click: () => { tab = id; renderTabs(); renderContent(); } } }));
  add('modules', t('modules'));
  for (const mod of state.modules) if (mod.effective && mod.surfaces.includes('panel')) add(mod.id, t(mod.name));
}

function renderContent() {
  const main = document.getElementById('content');
  main.replaceChildren();
  if (tab === 'modules') {
    for (const wave of [1, 2, 3]) for (const mod of state.modules.filter(m => m.wave === wave)) main.append(moduleCard(mod));
    return;
  }
  const render = panels.get(tab);
  if (!render) {
    if (!loadedPanels.has(tab)) {
      const id = tab;
      loadedPanels.add(id);
      const s = document.createElement('script');
      s.src = `/m/${tab}/panel.js`;
      s.onerror = s.onload = () => {
        if (panels.has(id)) return;
        loadedPanels.delete(id);
        s.remove();
        if (tab === id) main.textContent = t('loadFailed');
      };
      document.body.append(s);
    }
    return;
  }
  const host = el('div');
  main.append(host);
  try { render(host, panelApi(tab)); } catch (err) { host.textContent = String(err); }
}

function renderHeader() {
  document.getElementById('doctor').textContent = t('doctor');
  const cdp = state.cdp;
  const status = !cdp ? '' : cdp.idle ? t('idle') : !cdp.owner ? t('passive') : t('windows', { n: cdp.windows.length });
  const pt = state.diagnosis.powertools;
  document.getElementById('status').textContent = [pt.installed ? `Powertools ${pt.version}` : 'Powertools ✕', status].filter(Boolean).join(' · ');
  const box = document.getElementById('findings');
  box.replaceChildren(...state.diagnosis.findings.map(f => el('div', { class: `finding ${f.level}`, text: f.message })));
}

function showError(err) {
  document.getElementById('findings').textContent = String(err.message || err);
}
async function refresh() {
  state = await api('/api/state');
  if (tab !== 'modules' && !state.modules.some(m => m.id === tab && m.effective)) tab = 'modules';
  renderHeader();
  renderTabs();
  renderContent();
}

document.getElementById('doctor').addEventListener('click', () => api('/api/doctor', {}).then(refresh).catch(showError));
refresh().catch(err => { document.getElementById('content').textContent = String(err); });
setInterval(() => { if (tab === 'modules') refresh().catch(() => {}); }, 15000);
})();
