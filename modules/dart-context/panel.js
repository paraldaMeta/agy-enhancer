window.PlusPanels.register('dart-context', (host, api) => {
  host.append(api.el('p', { class: 'muted', text: api.t({
    'zh-CN': 'ptmod-plus 提供 dart_context__ 工具（原 agy-dart context）。侧栏仪表盘与输出过滤 Hook 未打包进 Enhancer；需要完整 agy-dart 请单独安装并与本模块二选一。',
    'zh-TW': 'ptmod-plus 提供 dart_context__ 工具。完整 agy-dart 請單獨安裝並二選一。',
    en: 'Find dart_context__ tools in ptmod-plus (from agy-dart). Full agy-dart sidecar and filter hooks are not bundled; use standalone agy-dart instead if you need them.'
  }) }));
});
