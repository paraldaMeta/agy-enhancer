export default function panel(host, api) {
  const t = api.t;
  host.append(api.el('p', { class: 'muted', text: t({
    'zh-CN': 'MCP 服务器名 fast（batch_search、apply_edits、read_slices、quick_outline、run_checks）。会话开始时会注入工作区快照。在 Antigravity 里把 fast 工具标为 eager 可获得最佳体验。',
    'zh-TW': 'MCP 伺服器名 fast。工作階段開始時會注入工作區快照。',
    en: 'MCP server id is fast (batch_search, apply_edits, read_slices, quick_outline, run_checks). A workspace snapshot runs on SessionStart. Mark fast tools eager in Antigravity for best results.'
  }) }));
}