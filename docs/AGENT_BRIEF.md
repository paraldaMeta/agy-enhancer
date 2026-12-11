# 移植任务通用说明（给子代理）

项目：`/Users/oscar/Documents/Codex/agy-unified`，Antigravity 2.0 桌面端（agy）的伴生插件 `agy-powertools-mods-plus`。它和单独安装的 Agy Powertools 并排运行，绝不能与之冲突。上游项目都浅克隆在 `upstream/` 下。

开工前先读：

- `docs/MODULES.md`：模块接口和硬性规则
- `docs/INTEGRATION_PLAN.md`
- 示例模块 `modules/hide-on-close/`
- 框架：`page/runtime.js`、`lib/core.mjs`、`sidecars/plus/server.mjs`、`sidecars/plus/ui/app.js`、`tests/helpers/page-env.mjs`、`tests/helpers/fake-cdp.mjs`、`tests/compliance.test.mjs`

**续做说明：** 上一轮同样的任务中途被打断，你的模块目录里可能已有部分文件。先审阅：好的保留，坏的修掉，缺的补齐。不要从头覆盖能用的代码。

规则：

1. 只在分配给你的目录里创建或修改文件。不要改 `lib/`、`page/`、`scripts/`、`sidecars/`、`tests/`、`docs/`、`NOTICE.md`、`package.json` 或其他模块。框架缺什么，先在模块内绕过；绕不过就在最终报告里写清楚需要的最小改动。
2. 不写真实的 `~/.gemini`，不运行安装器，不 `git commit`，测试中不发真实网络请求。
3. 与 Agy Powertools 重复的东西一律不搬：宿主界面汉化、主题和宿主 CSS 变量、上下文 / 额度圆环、tok/s、用量看板、币种、代理、账号切换、更新器、启动器 / 重启、`app.asar` 补丁、Office 预览。
4. 页面代码只用 `ctx` 提供的 API，`dispose` 后零残留。类名统一 `ptmod-plus-<id>-*`。宿主 CSS 变量只读不写。不用 `innerHTML`/`eval`。
5. Powertools 会把宿主界面翻成中文：匹配原生元素用 `data-testid` / aria / 结构，不要只认英文文字；必须匹配文字时中英都接受。不要碰 `[data-agy-powertools-root]`、`[data-agy-management-page]` 和 `__agy*` 全局变量。
6. 所有面向用户的文字提供 zh-CN、zh-TW、en。
7. 测试写在 `modules/<id>/<id>.test.mjs`（`node:test`，页面部分用 jsdom）。运行 `cd /Users/oscar/Documents/Codex/agy-unified && npm test`，确保你的测试通过。其他代理在并行改别的目录，明显属于他们的失败只需报告。
8. 只从 MIT / 0BSD 代码移植，并在 `module.json.source` 注明。`ONEGAYI_agy-ui-toolkit` 和 `yuexps_Antigravity-Hans` 没有许可证：只能参考行为，`license` 写 `clean-room`，不得复制代码或注释。

最终报告（简明）需包含：

- 创建或修改的文件
- 需要追加到 `NOTICE.md` 的行（项目、许可证、版权行、文件）
- 需要的框架改动
- 依赖的 DOM 选择器或数据格式，以及把握程度
- 在真实 Antigravity 里的手动测试步骤
