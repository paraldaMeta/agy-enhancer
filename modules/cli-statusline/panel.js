(() => {
  const ID = 'cli-statusline';
  const P = 'ptmod-plus-cli-statusline';
  const S = {
    title: { 'zh-CN': 'agy CLI 状态栏', 'zh-TW': 'agy CLI 狀態列', en: 'agy CLI status line' },
    intro: {
      'zh-CN': '只修改 ~/.gemini/antigravity-cli/settings.json 里的 statusLine 一项，原值备份在本插件数据目录，卸载时还原。改完需重新打开 agy。',
      'zh-TW': '只修改 ~/.gemini/antigravity-cli/settings.json 裡的 statusLine 一項，原值備份在本外掛資料目錄，解除安裝時還原。改完需重新開啟 agy。',
      en: 'Only the statusLine key in ~/.gemini/antigravity-cli/settings.json is changed. The previous value is backed up in this plugin\'s data folder and restored on uninstall. Reopen agy afterwards.'
    },
    installed: { 'zh-CN': '已安装', 'zh-TW': '已安裝', en: 'Installed' },
    notInstalled: { 'zh-CN': '未安装', 'zh-TW': '未安裝', en: 'Not installed' },
    disabled: { 'zh-CN': '（在 agy 中已用 /statusline off 关闭）', 'zh-TW': '（在 agy 中已用 /statusline off 關閉）', en: '(turned off in agy with /statusline off)' },
    stale: { 'zh-CN': '选项已变化，点「安装 / 更新」同步。', 'zh-TW': '選項已變更，點「安裝 / 更新」同步。', en: 'Options changed; click Install / update to sync.' },
    noCli: { 'zh-CN': '未检测到 ~/.gemini/antigravity-cli，安装时会创建配置文件。', 'zh-TW': '未偵測到 ~/.gemini/antigravity-cli，安裝時會建立設定檔。', en: '~/.gemini/antigravity-cli not found; installing will create the settings file.' },
    foreign: { 'zh-CN': '已有其他状态栏配置：{v}', 'zh-TW': '已有其他狀態列設定：{v}', en: 'Another statusLine is configured: {v}' },
    install: { 'zh-CN': '安装 / 更新', 'zh-TW': '安裝 / 更新', en: 'Install / update' },
    replace: { 'zh-CN': '替换（先备份原配置）', 'zh-TW': '取代（先備份原設定）', en: 'Replace (back up the current one)' },
    uninstall: { 'zh-CN': '卸载并还原', 'zh-TW': '解除安裝並還原', en: 'Uninstall and restore' },
    preview: { 'zh-CN': '预览（示例数据）', 'zh-TW': '預覽（範例資料）', en: 'Preview (sample data)' },
    done: { 'zh-CN': '完成，重新打开 agy 生效。', 'zh-TW': '完成，重新開啟 agy 生效。', en: 'Done. Reopen agy to apply.' },
    restored: { 'zh-CN': '已还原原来的状态栏配置。', 'zh-TW': '已還原原來的狀態列設定。', en: 'Previous statusLine restored.' },
    kept: { 'zh-CN': '状态栏已被其他配置替换，未改动它，只清理了备份。', 'zh-TW': '狀態列已被其他設定取代，未改動它，只清理了備份。', en: 'statusLine was replaced by something else; left it untouched and dropped our backup.' },
    command: { 'zh-CN': '命令', 'zh-TW': '指令', en: 'Command' }
  };
  const CSS = `.${P}{display:grid;gap:10px}.${P} pre{margin:0;padding:8px;border-radius:6px;background:var(--bg);border:1px solid var(--border);overflow:auto;font:12px/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre}.${P} code{word-break:break-all;font-size:11px}.${P}-warn{color:var(--warn)}.${P}-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}`;

  function render(host, api) {
    const t = (k, vars) => api.t(S[k], vars);
    const el = api.el;
    const root = el('div', { class: P });
    host.replaceChildren(el('style', { text: CSS }), root);
    const msg = el('p', { class: 'muted' });

    const act = (fn, okText) => async () => {
      msg.textContent = '…';
      try {
        const res = await fn();
        msg.textContent = typeof okText === 'function' ? okText(res) : okText;
      } catch (err) {
        msg.textContent = String(err.message || err);
      }
      draw();
    };

    async function draw() {
      let st;
      let preview = '';
      try {
        [st, { text: preview }] = await Promise.all([api.get('/status'), api.get('/preview')]);
      } catch (err) {
        root.replaceChildren(el('p', { class: `${P}-warn`, text: String(err.message || err) }));
        return;
      }
      const lines = [el('h3', { text: t('title') }), el('p', { class: 'muted', text: t('intro') })];
      lines.push(el('p', {}, [el('strong', { text: st.installed ? t('installed') : t('notInstalled') }), st.installed && !st.enabled ? ` ${t('disabled')}` : '']));
      if (!st.cliDetected) lines.push(el('p', { class: 'muted', text: t('noCli') }));
      if (st.error) lines.push(el('p', { class: `${P}-warn`, text: st.error }));
      if (st.stale) lines.push(el('p', { class: `${P}-warn`, text: t('stale') }));
      if (st.foreign) lines.push(el('p', { class: `${P}-warn`, text: t('foreign', { v: st.foreign.command || st.foreign.type || '?' }) }));
      const buttons = el('div', { class: `${P}-row` });
      if (st.foreign) buttons.append(el('button', { type: 'button', text: t('replace'), on: { click: act(() => api.post('/install', { force: true }), t('done')) } }));
      else buttons.append(el('button', { type: 'button', class: 'primary', text: t('install'), on: { click: act(() => api.post('/install', {}), t('done')) } }));
      if (st.installed || st.backup) {
        buttons.append(el('button', { type: 'button', text: t('uninstall'), on: { click: act(() => api.post('/uninstall', {}), res => (res.restored ? t('restored') : res.preservedForeign ? t('kept') : t('done'))) } }));
      }
      lines.push(buttons, msg);
      if (st.command) lines.push(el('p', { class: 'muted' }, [`${t('command')}: `, el('code', { text: st.command })]));
      lines.push(el('h3', { text: t('preview') }), el('pre', { text: preview }));
      root.replaceChildren(el('div', { class: 'card' }, lines));
    }

    draw();
  }

  window.PlusPanels.register(ID, render);
})();
