# Agy Enhancer

> Google Antigravity 2.0 桌面端（agy）的增强合集。整合社区增强功能，按模块检测已知冲突，可与 [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools) 并排运行。

[English](#english) · [功能](#功能) · [安装](#安装) · [如何做到不冲突](#如何做到不冲突) · [致谢](#致谢)

---

## 为什么做这个

agy 的增强插件越来越多：主题、汉化、上下文圆环、自动压缩、远程控制……可它们大多各自注入页面、各自改写界面，同时装两三个就会互相覆盖、重复显示，甚至把客户端搞崩。

Agy Enhancer 的做法是：

- **以 Powertools 为底座。** Powertools 已经有的（界面多语言、主题、上下文 / 额度圆环、用量看板、会话分叉、账号切换、Office 预览等）一概不重复实现。
- **只补 Powertools 没有的能力。** 从各项目里挑出独有、好用的功能，统一改写成模块。
- **一个插件、一个注入器、一个开关面板。** 所有模块默认关闭，按需开启；检测到冲突时自动挂起。

## 功能

20 个可选模块默认全部关闭，在侧栏「Agy Enhancer」面板中逐个开启。DeepSeek Harness 另走 Powertools 的适配器协议。

### 第一批：对话效率

| 模块 | 作用 |
| --- | --- |
| 自动压缩 | 上下文接近上限时自动或提示 `/compact`；按模型自适应阈值、空闲超时、压缩后回注关键记忆；支持自动交接到新会话 |
| 编码护栏 | 同一错误反复出现时熔断，打断死循环；每轮对话前做 **git 影子检查点**（隐藏 ref，不碰你的暂存区、工作区和分支），可随时回滚 |
| 时间旅行撤销 | 双击 Esc 或点原生「撤回」，弹出「对话 + 代码 / 仅对话 / 仅代码」选择，带差异预览，原提示词连同换行和 @提及一起回填 |
| 阅读位置记忆 | 切换会话后回到原来读到的那条消息；你一动滚轮就立即交还控制；分屏各自记忆 |
| 关闭即隐藏 | 点关闭只隐藏窗口，后台任务不中断（macOS / Windows） |

### 第二批：信息与组织

| 模块 | 作用 |
| --- | --- |
| 批量工具 (agy-fast) | 内置 [agy-fast](https://github.com/INK-Q/agy-fast) MCP（批量搜索、原子多文件编辑、符号切片、并发检查）+ 会话启动快照 |
| Tokless 省流技能 | 附带 [tokless](https://github.com/daoif/tokless) 智能体技能（骨架提取 / 账单审计指引，无硬拦截 Hook） |
| 上下文守护 (agy-dart) | 内置 [agy-dart](https://github.com/zou172866/Antigravity-agy-dart) 的 **context** MCP（索引与输出过滤）；不含 agy-dart 全套 Hook / 侧栏 |
| CLI HUD (agy-hud) | 可选把 [agy-hud](https://github.com/franksde/agy-hud) 装进 `agy` CLI 状态栏（与下方「agy CLI 状态栏」二选一） |
| 会话洞察 | 逐次请求日志（模型、Token、首字延迟、耗时、速度）、会话审计（改过的文件、跑过的命令、可跳转步骤）、跨会话统计（时段热力图、7 日趋势）；附带只读 MCP 工具 |
| agy CLI 状态栏 | 一键给终端版 `agy` 装上状态栏，自动备份原配置，卸载即还原 |
| 项目图标 | 给侧栏项目设置图标、emoji 和颜色 |
| 侧栏层级与置顶 | 会话按项目缩进显示，常用项目置顶，不重排原生节点 |
| 常用提示词 | 输入框旁的灯泡按钮，一键把收藏的提示词插入光标处；MCP 可读写 |
| DeepSeek Harness 子代理 | 按 Powertools 官方伴生协议接入 `dsh`，让 DeepSeek 作为子智能体后端；默认拒绝完全访问权限 |

### 第三批：远程与个性化

| 模块 | 作用 |
| --- | --- |
| 模型管理 | 模型菜单里收藏、隐藏、排序、自定义快捷键；可切换「元素周期表」视图并显示参考价格；推理强度滑块 |
| 飞书 / 企微远程遥控 | 扫码建机器人，在手机上给 agy 发任务、切换会话、截长图、收完成通知；只认绑定的本人，**不执行任何 shell 命令** |
| 离线资料库 | 浏览、搜索所有会话产出的文件，预览图片、Markdown、PDF，一键打开或在 Finder 中显示 |
| 流体交互 | 弹簧动画、按压反馈、弹层从锚点展开；系统开启「减少动态效果」时自动停用 |
| Clawd 像素螃蟹 | 角落里的像素小螃蟹，智能体工作时它在打字，完成时庆祝 |
| 首页字符水波 | 新会话首页背后的 ASCII 水波，点空白处泛起涟漪 |

## 安装

要求：Antigravity 2.0 桌面端、Node.js ≥ 22.13。强烈建议同时安装 [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools)（不装也能用）。

```bash
git clone https://github.com/paraldaMeta/agy-enhancer.git
cd agy-enhancer
npm run install:local     # 复制到 ~/.gemini/config/plugins/ 并启用
```

下次启动 Antigravity 后，点击右上角的侧面板按钮（Toggle Side Panel），选择「插件 → Agy Enhancer」。在「模块」页点击各项右侧的开关。Enhancer 不会启动或重启客户端。Powertools 的 macOS 冷启动自动重启设置仍由 Powertools 管理。

如果更新后旧窗口仍只显示标题，可用 **File → New Window** 打开新窗口，进入同一会话，再打开右侧的 Agy Enhancer。无需退出原会话。

### 从 0.1 升级到 0.2

已启用的用户可以在更新源码后运行 `node scripts/install.mjs --no-enable`，只更新安装文件，保留宿主配置和模块开关。安装器会在插件目录外准备并校验新文件，替换失败时回滚。普通安装与卸载会先检查宿主配置，格式错误或检测到并发修改时停止写入。

- 宿主只注册 `ptmod-plus`。原 Fast 和 Dart 工具现有 `fast_batch__` 和 `dart_context__` 前缀。已保存的工具引用需要改用新名称。
- Dart 需要带 SQLite FTS5 的 Node.js。启用时先验证当前运行时，再检查环境变量 `PTMOD_PLUS_DART_NODE` 指定的绝对路径和用户目录下的 `.local/bin/node`。都不兼容时只挂起 Dart。
- 模块开关会更新工具清单，调用前会再次检查冲突。客户端若缓存旧清单，请在方便时重新加载插件。Fast 会话快照、编码护栏、自动压缩的 Hook 和 Tokless 技能也需等宿主重新读取注册文件。
- 默认没有活动 Hook、Tokless 技能或页面连接。侧栏面板和统一 MCP 入口仍可被宿主启动。在面板中，「已启用」表示配置生效，页面模块只有挂载成功才显示「运行中」。
- CLI HUD 和 CLI 状态栏共用 `statusLine`。切换时会停用上一项，安装新命令仍须在相应面板点「安装 / 更新」。关闭或卸载时只还原属于本插件的命令，保留后来改用的第三方命令。

### 卸载

```bash
npm run uninstall:local            # 移除插件，保留你的设置和数据
node scripts/uninstall.mjs --purge # 连数据一起删除
```

> 插件 ID 是 `agy-powertools-mods-plus`。这是 Powertools 伴生插件规范要求的命名，Powertools 据此识别并与之协同。

## 如何做到不冲突

| 规则 | 做法 |
| --- | --- |
| Powertools | 按模块检查已声明的原生设置。遇到已启用的重叠功能时自动挂起 |
| 不和其他插件打架 | 检测到 agy-beautify、agy-claude-style、context-monitor 等同类插件启用时，自动挂起重叠的模块，面板中说明原因 |
| 不改客户端 | 不修改 `app.asar` 和任何二进制；不写入 Powertools 的文件 |
| 不污染页面 | 只通过 CDP `Runtime.evaluate` 注入；所有节点、类名带 `ptmod-plus-` 前缀；不改宿主 CSS 变量；不做界面翻译（交给 Powertools） |
| 页面与进程 | 关闭最后一个页面模块或失去实例锁后断开 CDP。独立 agy-fast、agy-dart 或已知同类 MCP 启用时暂停内置批量与上下文工具 |
| 快捷键不撞车 | 比对 Powertools 和其他模块的快捷键，模型管理会跳过已被 Powertools 占用的组合 |

面板里的「冲突检查」可随时重新扫描。识别范围取决于插件清单、宿主启用状态、已知 MCP 名称与路径和模块声明。自定义别名或未知插件可能需要手动排查。

## 开发

```bash
npm ci
npm test        # 框架、模块、真实安装包入口、冲突与卸载回归测试
```

目录：`lib/` 框架、`page/runtime.js` 页面运行时、`modules/<id>/` 各模块、`sidecars/plus/` 面板服务、`adapters/dsh/` 子代理适配器。模块编写规范见 [docs/MODULES.md](docs/MODULES.md)，整合思路见 [docs/INTEGRATION_PLAN.md](docs/INTEGRATION_PLAN.md)。

> 当前为 0.2.0 预览版。若缺少 `upstream/WhiteBr1ck_agy-powertools/lib/companion-adapter-bridge.mjs`，测试会跳过 Powertools 桥接用例。部分原生界面选择器仍需要在不同版本的 Antigravity 上验证。

## 致谢

本项目整合并改写了以下开源项目的代码，详见 [NOTICE.md](NOTICE.md)：

- [WhiteBr1ck/agy-powertools](https://github.com/WhiteBr1ck/agy-powertools)：底座与伴生插件规范
- [0DNANCY/agy-claude-style](https://github.com/0DNANCY/agy-claude-style)
- [FableFatale/antigravity-context-monitor](https://github.com/FableFatale/antigravity-context-monitor)
- [hongyanmo/agy-beautify](https://github.com/hongyanmo/agy-beautify)
- [wycocoyu/agy-context-dashboard](https://github.com/wycocoyu/agy-context-dashboard)
- [L245T/antigravity-plugin](https://github.com/L245T/antigravity-plugin)
- [lyufeng000/Antigravity-Mods](https://github.com/lyufeng000/Antigravity-Mods)
- [heekkll/AgyThemeOverview](https://github.com/heekkll/AgyThemeOverview)
- [imhanjie/agy-theme-pure](https://github.com/imhanjie/agy-theme-pure)
- [ONEGAYI/agy-ui-toolkit](https://github.com/ONEGAYI/agy-ui-toolkit)：仅参考行为，净室重写
- [INK-Q/agy-fast](https://github.com/INK-Q/agy-fast)
- [daoif/tokless](https://github.com/daoif/tokless)
- [zou172866/Antigravity-agy-dart](https://github.com/zou172866/Antigravity-agy-dart)
- [franksde/agy-hud](https://github.com/franksde/agy-hud)

本项目与 Google 无关。

## License

MIT

---

## English

**Agy Enhancer 0.2.0** is a companion plugin for Google Antigravity desktop. It works alongside [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools) and requires Node.js 22.13 or later.

**All 20 modules are opt-in.** They cover conversation tools, coding checkpoints, navigation, model selection, UI effects, remote control, a local library, Fast batch tools, Dart context tools, Tokless skills and two mutually exclusive CLI status lines. DeepSeek Harness uses the separate Powertools adapter protocol.

```bash
git clone https://github.com/paraldaMeta/agy-enhancer.git
cd agy-enhancer
npm run install:local
```

On the next launch, click **Toggle Side Panel** in the upper right, choose **Plugins → Agy Enhancer**, and turn on individual features under **Modules**. If the existing window still shows only the title after an update, choose **File → New Window**, open the same conversation and open the panel there.

For an existing installation, `node scripts/install.mjs --no-enable` updates files while preserving the host configuration. The installer and the plugin leave the running app and Powertools launch preferences alone.

- The sidecar scans for known overlaps and suspends affected modules. When all modules are off it loads no module APIs and opens no CDP connections.
- The single `ptmod-plus` MCP server exposes `fast_batch__` and `dart_context__` tools on demand. Update saved references from 0.1. Clients that cache lists may require a reload. The host must rescan hook and skill files after changes.
- Dart requires SQLite FTS5. If the current Node build lacks it, Enhancer checks `PTMOD_PLUS_DART_NODE` and `~/.local/bin/node` before suspending just that module.
- CLI switches and uninstall restore a previous status line only while Enhancer owns the current command. Run `npm run uninstall:local` to keep module data.

See [NOTICE.md](NOTICE.md) for third-party licenses. MIT licensed. This project is independent of Google.
