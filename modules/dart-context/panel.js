export default function panel(host, api) {
  host.append(api.el('p', { class: 'muted', text: api.t({
    'zh-CN': 'MCP 服务器名 dart-context（原 agy-dart context）。侧栏仪表盘与输出过滤 Hook 未打包进 Enhancer；需要完整 agy-dart 请单独安装并与本模块二选一。',
    'zh-TW': 'MCP 伺服器 dart-context。完整 agy-dart 請單獨安裝並二選一。',
    en: 'MCP server id dart-context (from agy-dart). Full agy-dart sidecar and filter hooks are not bundled; use standalone agy-dart instead if you need them.'
  }) }));
}