window.PlusPanels.register('fast-batch', (host, api) => {
  const t = api.t;
  host.append(api.el('p', { class: 'muted', text: t({
    'zh-CN': '在 ptmod-plus 中提供 fast_batch__ 前缀的批量工具。重新加载插件后，新会话可生成工作区快照。',
    'zh-TW': '在 ptmod-plus 提供 fast_batch__ 工具。重新載入外掛後，新工作階段可產生工作區快照。',
    en: 'Find fast_batch__ tools in ptmod-plus. Reload the plugin for workspace snapshots on new sessions.'
  }) }));
});
