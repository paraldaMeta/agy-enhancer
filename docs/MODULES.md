# 模块开发规范

每个功能是 `modules/<id>/` 下的一个目录，所有入口都由框架加载，模块之间互不 import。`modules/hide-on-close/` 是最小完整示例。

## module.json

```json
{
  "id": "scroll-keeper",                       // 与目录名相同，/^[a-z][a-z0-9-]{1,31}$/
  "wave": 1,
  "name":    { "zh-CN": "…", "zh-TW": "…", "en": "…" },
  "summary": { "zh-CN": "…", "zh-TW": "…", "en": "…" },
  "source": [{ "repo": "https://github.com/owner/repo", "license": "MIT|0BSD|clean-room", "files": ["…"] }],
  "surfaces": { "page": "page.js", "api": "api.mjs", "hook": "hook.mjs", "mcp": "mcp.mjs", "panel": "panel.js" },
  "hookEvents": ["PreInvocation", "Stop"],    // 需要 hook 入口
  "keys": ["Escape Escape"],                    // 声明占用的快捷键
  "conflictsWith": ["agy-ui-toolkit"],          // 这些插件启用时本模块自动挂起
  "powertoolsKeys": ["scrollMemory"],           // Powertools 的 settings.json 出现这些键时自动挂起
  "platforms": ["darwin", "win32"],             // 可选
  "options": {
    "thresholdK": { "type": "number", "default": 180, "min": 50, "max": 2000, "label": { "zh-CN": "阈值 (K tokens)", "en": "Threshold (K tokens)" } },
    "mode": { "type": "enum", "values": ["a", "b"], "default": "a", "labels": { "a": { "zh-CN": "…", "en": "…" } } }
  }
}
```

选项类型：`boolean`、`number`、`string`（可加 `secret: true`）、`enum`、`string[]`。所有模块默认关闭。

## page.js —— 注入到 Antigravity 主窗口

```js
globalThis.__ptmodPlus.define('<id>', ctx => {
  // 只通过 ctx 创建/挂载东西，dispose 时框架自动回收
  const root = ctx.root('slot', { parent, before });   // 自带 data-agy-ext-root，Powertools 汉化会跳过
  root.append(ctx.el('button', { class: 'ptmod-plus-<id>-btn', text: ctx.t({ 'zh-CN': '…', en: '…' }), on: { click } }));
  ctx.style(`.ptmod-plus-<id>-btn{color:var(--primary)}`);
  ctx.on(target, 'keydown', fn, true);
  ctx.observe(document.body, records => {}, { childList: true, subtree: true }); // 自动过滤本插件自己节点的变动
  ctx.every(1000, fn); ctx.after(500, fn);
  ctx.cleanup(() => { /* 还原任何打过的补丁 */ });
  const result = await ctx.call('rpcMethod', payload);   // 调 api.mjs 的 rpc
  ctx.onEvent('name', payload => {});                     // 接收 api.mjs 的 ctx.emit
  ctx.onOptions(next => {});                              // 选项变化，不重挂载
  return { dispose() {} };                                // 可选
});
```

硬性规则（`tests/compliance.test.mjs` 会检查）：

- 不用 `innerHTML` / `outerHTML` / `insertAdjacentHTML` / `eval` / `new Function`；`ctx.el` 拒绝 `on*` 字符串属性。
- 类名一律 `ptmod-plus-<id>-*`；不写任何宿主 CSS 变量（`--background`、`--primary`、`--vscode-*`、`--agy-*`…），只读取。
- 不碰 Powertools 的节点（`[data-agy-powertools-root]`、`[data-agy-management-page]`、`[data-agy-ext-root="agy-powertools"]`）和全局（`__agy*`）。
- 不翻译宿主界面文字。
- 页面里没有 Node API；需要文件、进程、网络时走 `ctx.call` → `api.mjs`。
- 选择器优先用 `data-testid` 等稳定属性；找不到锚点时安静地什么都不做，不要抛错。

## api.mjs —— 在 sidecar 进程里运行

```js
export default function createApi(ctx) {
  // ctx: id, dataDir(模块私有目录), appDataDir(~/.gemini/antigravity), brainDir, getOptions(), isEnabled(), lang(), log(),
  //      emit(name, payload) → 推给页面, cdp.evaluate(expr) / cdp.client() → 主窗口
  return {
    rpc: { async method(payload, meta) { return {}; } },
    routes: { 'GET /list': async ({ url }) => ({ items: [] }), 'POST /save': async ({ body }) => ({}) },  // 面板用：/api/m/<id>/list
    async start() {}, async stop() {}, onOptions(options) {}
  };
}
```

模块启用时调用 `start`，关闭或被挂起时调用 `stop`；后台定时器、子进程、网络连接都必须在 `stop` 里释放。

## hook.mjs —— Antigravity hooks

```js
export default async function handle(ctx) {
  // ctx.event: 'PreInvocation' | 'PostInvocation' | 'PreToolUse' | 'PostToolUse' | 'Stop'
  // ctx.payload: Antigravity 传入的 JSON（conversationId、transcriptPath、lastUserInput、toolName…）
  // ctx.options, ctx.dataDir, ctx.lang, ctx.brainDir
  return null; // 或 { injectSteps: [{ systemMessage: { systemMessage } } | { errorMessage: { userMessage } }], terminationBehavior: 'terminate' }
}
```

一次 hook 调用里所有模块共享 8 秒预算，超时的模块结果被丢弃。

## mcp.mjs —— MCP 工具

```js
export default function tools(ctx) {
  return [{ name: 'list', description: '…', inputSchema: { type: 'object', properties: {} }, handler: async args => ({}) }];
}
```

工具名会被加前缀成 `<id 下划线化>__<name>`，全部挂在唯一的 `ptmod-plus` MCP server 下。MCP 进程里没有 CDP。

## panel.js —— sidecar 面板里的专属视图

```js
window.PlusPanels.register('<id>', (host, api) => {
  // api: lang, t(dict), el(tag, props, children), get('/list'), post('/save', body)
  host.append(api.el('h3', { text: api.t({ 'zh-CN': '…', en: '…' }) }));
});
```

## 测试

模块测试放在 `modules/<id>/<id>.test.mjs`，用 `node:test`：

- 页面：`tests/helpers/page-env.mjs` 的 `createPageEnv({ html, rpc })` → `loadModule(id)` → `enable(id, options)` → 断言 → `disable(id)` 后 `residue() === 0`。
- api / hook / mcp：直接 import 默认导出，传入假的 ctx（`dataDir` 用 `mkdtempSync`）。

## 移植上游代码

- 只从 MIT / 0BSD 仓库搬代码，并在 `module.json.source` 写明仓库和文件；`NOTICE.md` 追加一行。
- 无许可证仓库（Antigravity-Hans、agy-ui-toolkit）只能看行为，`license` 写 `clean-room`，不得复制代码或注释。
- 上游里与 Powertools 重复的部分（汉化、主题变量、额度环、用量看板、代理、账号、更新器、启动器）一律不搬。
