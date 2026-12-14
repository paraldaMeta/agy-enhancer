export default function panel(host, api) {
  const t = api.t;
  host.append(api.el('p', { class: 'muted', text: t({
    'zh-CN': '配置写在 ~/.config/agy-hud/config.json（或 doctor 返回的路径）。安装后在此面板点「安装 / 更新」写入 agy CLI 的 statusLine。与「agy CLI 状态栏」模块请勿同时启用。',
    'zh-TW': '設定寫在 ~/.config/agy-hud/config.json。與「agy CLI 狀態欄」請勿同時啟用。',
    en: 'Configure ~/.config/agy-hud/config.json (see agy-hud doctor). Use Install here to wire the agy CLI statusLine. Do not enable together with cli-statusline.'
  }) }));

  const row = api.el('div', { class: 'ptmod-plus-cli-hud-actions' });
  const install = api.el('button', {
    class: 'primary',
    text: t({ 'zh-CN': '安装 / 更新', 'zh-TW': '安裝 / 更新', en: 'Install / update' }),
    on: { click: async () => { await api.post('install', {}); await refresh(); } }
  });
  const uninstall = api.el('button', {
    text: t({ 'zh-CN': '卸载并还原', 'zh-TW': '解除安裝並還原', en: 'Uninstall & restore' }),
    on: { click: async () => { await api.post('uninstall', {}); await refresh(); } }
  });
  const statusEl = api.el('pre', { class: 'muted' });
  row.append(install, uninstall);
  host.append(row, statusEl);

  async function refresh() {
    const s = await api.get('status');
    statusEl.textContent = JSON.stringify(s, null, 2);
  }
  void refresh();
}