window.PlusPanels.register('tokless-skills', (host, api) => {
  host.append(api.el('p', { class: 'muted', text: api.t({
    'zh-CN': '技能已安装在插件 skills/tokless/（code-skeleton、token-audit）。重启 Antigravity 后智能体会自动发现。完整 CLI（tokless skeleton / audit）请用 npx tokless@latest install。',
    'zh-TW': '技能已安裝在插件 skills/tokless/。完整 CLI 請用 npx tokless。',
    en: 'Skills ship under plugin skills/tokless/. Restart Antigravity so agents pick them up. For the full tokless CLI use npx tokless@latest install.'
  }) }));
});
