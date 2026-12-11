# agy-powertools-mods-plus 整合方案

目标：把 GitHub 上 12 个 Antigravity（agy）增强项目里 **Powertools 没有的功能** 合成一个伴生插件，与 Powertools 并排运行，功能不重复、运行时不冲突。

调研快照：2026-12-11，上游代码浅克隆在 `upstream/`（不入库）。

## 1. 总体结构

```
~/.gemini/config/plugins/
  agy-powertools/              ← 上游 Powertools 原样安装、原样自动更新，本项目从不写入
  agy-powertools-mods-plus/    ← 本项目
    plugin.json
    hooks.json                 ← 只用 ptmod-plus/* 命名空间
    mcp_config.json            ← 只注册 ptmod-plus 一个 MCP server
    subagent-adapter.json      ← 额外子代理后端走 Powertools 官方适配器协议
    sidecars/plus/             ← 唯一的常驻进程：CDP 监督器 + 面板 Web UI
    modules/<id>/              ← 每个功能一个模块，默认关闭
~/.gemini/antigravity/plugin_data/agy-powertools-mods-plus/   ← 本项目全部数据
```

不 fork Powertools 的原因：它约 14 MB JS、几乎每天发版，fork 之后无法跟进。走官方伴生插件规范（`docs/COMPANION_PLUGINS.md`），Powertools 升级不会影响本项目。

## 2. 不冲突规则（硬约束，写进测试）

| 冲突面 | 规则 |
| --- | --- |
| 启动与调试端口 | 不提供启动器、不重启客户端、不加 `--remote-debugging-port`；只读 Powertools 已经打开的 `DevToolsActivePort`。端口不存在时整个页面注入层休眠。 |
| CDP 注入 | 全插件只有一个 CDP 客户端（sidecar 内，pid 锁保证单实例）；只用 `Runtime.evaluate`，不用 `addScriptToEvaluateOnNewDocument`；页面全局只占 `globalThis.__ptmodPlus`。 |
| DOM | 自有节点一律挂 `data-agy-ext-root="agy-powertools-mods-plus"`（Powertools 的 i18n 会自动跳过它）；类名前缀 `.ptmod-plus-*`；不观察、不修改 `[data-agy-powertools-root]`、`[data-agy-management-page]` 等 Powertools 节点。 |
| CSS | 只读取宿主和 Powertools 的语义变量（`--background`、`--primary`、`--agy-fw-*`…）；永不改写宿主变量；主题类模块只能输出作用于自有节点的样式。 |
| i18n | 本项目不做任何宿主界面翻译。模块自身文案走 Powertools 当前 `language` 设置（只读 `settings.json`）。 |
| 快捷键 | 每个模块声明自己的按键；注册前检查 Powertools 是否已占用，冲突则不启用并在面板提示。 |
| Hooks / MCP | 名字全部加 `ptmod-plus` 前缀；同一事件只挂一个入口脚本，由它分发给各模块。 |
| 文件 | 不改 `app.asar`、`language_server` 二进制或任何客户端安装文件；不写 `agy-powertools/` 目录和它的 `plugin_data`。 |
| 其他增强插件 | 启动时扫描 `~/.gemini/config/plugins/`，若发现 beautify、claude-style、context-dashboard、theme-pure 等与某模块重叠的插件处于启用状态，该模块自动停用并提示（思路取自 agy-beautify 的冲突检测）。 |

## 3. 功能取舍总表

### 3.1 纳入（Powertools 没有）

| 模块 | 来源（许可证） | 实现方式 | 与 Powertools 的接触面 | 批次 |
| --- | --- | --- | --- | --- |
| 自动压缩：阈值触发 `/compact`、按模型自适应阈值、空闲 TTL、压缩后记忆回注 | FableFatale/antigravity-context-monitor（MIT） | hooks（`PreInvocation`/`Stop`）+ sidecar | 无 DOM；只读会话数据 | 1 |
| 会话滚动位置记忆 | ONEGAYI/agy-ui-toolkit 的 scroll-keeper（**无许可证，只参考行为，净室重写**） | CDP 页面脚本 | 恢复窗口内抑制自动贴底，用户一动滚轮立即交还；需与 Powertools 贴底逻辑联调 | 1 |
| 时间旅行撤销：双击 Esc 打开「对话 + 代码 / 仅对话 / 仅代码」面板 | 0DNANCY/agy-claude-style `ui-rewind.js`（MIT） | CDP 页面脚本 | Esc 只在输入框为空时接管 | 1 |
| 编码护栏：循环熔断、git 影子检查点 | agy-claude-style `hooks/cockpit-hook.mjs`（MIT） | hooks | 无 | 1 |
| 关闭窗口改为隐藏 | agy-claude-style `hide-on-close.js`（MIT） | CDP 页面脚本 | 无 | 1 |
| MCP 状态检测修复（Redux 回退） | L245T/antigravity-plugin `native-mcp.js`（0BSD） | CDP 页面脚本，约 60 行 | 无 | 1 |
| 冲突医生：扫描已装插件、动态库注入、残留节点 | hongyanmo/agy-beautify `conflict_detector.mjs`（MIT） | sidecar 面板 | 只读 | 1（同时作为第 2 节最后一条规则的实现） |
| 单次请求日志、会话审计（文件 / 命令 / 步骤 / 跳转）、跨会话洞察 | wycocoyu/agy-context-dashboard（MIT） | sidecar 面板 | 无 DOM；与 Powertools 看板互补，不重画圆环 | 2 |
| `agy` CLI 状态栏 | agy-context-dashboard `cli/statusline.mjs`（MIT） | 独立安装到 CLI 配置 | 无 | 2 |
| 项目图标 / emoji / 颜色，侧栏文件夹层级与项目置顶 | L245T（0BSD）+ heekkll/AgyThemeOverview（MIT） | CDP 页面脚本 | 侧栏：Powertools 有侧栏监控，需避开它的节点 | 2 |
| 常用提示词库 | imhanjie/agy-theme-pure（MIT） | CDP 页面脚本，输入框旁按钮 | 输入框区域，需与 Powertools 的 git 分支条、额度环错位放置 | 2 |
| DeepSeek Harness / OpenAI 兼容子代理后端 | agy-beautify `ext_subagent.mjs`（MIT） | 改写成 `subagent-adapter.json` 适配器，交给 Powertools 子智能体调度 | 走官方协议，零冲突 | 2 |
| 模型管理（收藏、隐藏、排序、快捷键）+ 周期表选择器 + 等效 API 价格 | L245T `model-controls.js`（0BSD）+ lyufeng000/Antigravity-Mods（MIT，**只取界面，不取 asar 补丁**） | CDP 页面脚本 | 模型菜单与 Powertools 的额度环相邻，碰撞风险最高 | 3 |
| 飞书 / 企微远程控制（扫码建机器人、长截图、可见投递） | agy-beautify `im_bridge.mjs`（MIT） | sidecar + 少量页面动作 | 需要往输入框投递消息 | 3 |
| 离线资料库（产物浏览、3D / PDF 预览） | L245T `library*.js`（0BSD） | sidecar 面板 | Office 预览 Powertools 已有，只取资料库浏览部分 | 3 |
| Apple 流体交互 / Clawd 像素宠物 / 首页水波 | agy-claude-style（MIT，需保留其上游致谢） | CDP 页面脚本 + 仅作用于自有节点的样式 | 纯装饰，默认关闭 | 3 |

### 3.2 不纳入

| 功能 | 出现在 | 原因 |
| --- | --- | --- |
| 宿主界面汉化 / 多语言 | Hans、desktop-zhcn、beautify、L245T、context-dashboard、claude-style、theme-pure | Powertools 已有 13 种语言；两个翻译器会互相改写同一批文字节点 |
| 主题、字体、壁纸、液态玻璃、配色工坊 | beautify、claude-style、theme-pure、heekkll | Powertools 有自定义 CSS 主题管理器；改写宿主 CSS 变量必然打架。想要这些外观，做成 Powertools 自定义 CSS 主题文件即可 |
| 上下文 / 缓存 / 额度圆环、tok/s、TTFT、HUD | 几乎所有项目 | Powertools 已有 |
| 用量看板、币种、热力图 | beautify、claude-style、context-dashboard、L245T | Powertools 已有 |
| 会话分叉、原地编辑、文件右键、Office 预览、任务进度卡、未读角标 | beautify、claude-style、theme-pure | Powertools 已有 |
| 多账号切换、免 TUN 代理、SSH 远程统计、自动更新 | beautify、claude-style、context-dashboard | Powertools 已有；两套账号库或代理会互相覆盖 |
| 修改 `app.asar` / `language_server` 二进制 | desktop-zhcn、Antigravity-Mods | 违反伴生插件红线，客户端一升级就坏 |
| Gemini 同窗融合、电脑操作（Cua）、外部浏览器 MCP | L245T | 依赖它自己的启动器和守护进程，与 Powertools 的启动方式冲突；如需要，应作为独立工具使用 |
| Antigravity IDE（VS Code 分支）汉化 | Hans | 不同产品；Hans 也没有许可证 |
| 子代理模型徽章 | ui-toolkit | 与 Powertools 子代理模型标签重复 |

## 4. 许可证

- 可合并代码：Powertools、beautify、claude-style、context-dashboard、theme-pure、heekkll、Antigravity-Mods、context-monitor、desktop-zhcn、agent-team（MIT），L245T（0BSD）。逐个文件保留原版权声明，在 `NOTICE.md` 列出来源；claude-style 还要求致谢 Nwflower、Microqian2th、mobius。
- 只能参考：`yuexps/Antigravity-Hans`、`ONEGAYI/agy-ui-toolkit` 没有许可证，不复制任何代码。

## 5. 验证方式

1. 合规测试：静态扫描本项目，禁止出现 `innerHTML`/`eval`、写 `agy-powertools/` 路径、改宿主 CSS 变量、`addScriptToEvaluateOnNewDocument`。
2. 每个页面模块提供 `mount` / `dispose`，dispose 后 DOM 和全局变量零残留（对照 Powertools 的 i18n 排除选择器做断言）。
3. 在装有 Powertools 的真实 Antigravity 上逐模块开关，确认 Powertools 的圆环、汉化、侧栏、设置页无变化。
