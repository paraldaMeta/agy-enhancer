# Agy Enhancer

> Google Antigravity 2.0 桌面端（agy）的增强合集。把社区里 13 个 agy 增强项目的精华整合成一个插件，**去掉重复功能、避免互相冲突**，并与 [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools) 并排运行。

[English](#english) · [功能](#功能) · [安装](#安装) · [如何做到不冲突](#如何做到不冲突) · [致谢](#致谢)

---

## 为什么做这个

agy 的增强插件越来越多：主题、汉化、上下文圆环、自动压缩、远程控制……可它们大多各自注入页面、各自改写界面，同时装两三个就会互相覆盖、重复显示，甚至把客户端搞崩。

Agy Enhancer 的做法是：

- **以 Powertools 为底座。** Powertools 已经有的（界面多语言、主题、上下文 / 额度圆环、用量看板、会话分叉、账号切换、Office 预览等）一概不重复实现。
- **只补 Powertools 没有的能力。** 从各项目里挑出独有、好用的功能，统一改写成模块。
- **一个插件、一个注入器、一个开关面板。** 所有模块默认关闭，按需开启；检测到冲突时自动挂起。

## 功能

16 个模块，全部默认关闭，在侧栏「Agy Enhancer」面板中逐个开启。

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

重启 Antigravity，打开侧栏的「Agy Enhancer」面板，按需开启模块。

卸载：

```bash
npm run uninstall:local            # 移除插件，保留你的设置和数据
node scripts/uninstall.mjs --purge # 连数据一起删除
```

> 插件 ID 是 `agy-powertools-mods-plus`。这是 Powertools 伴生插件规范要求的命名，Powertools 据此识别并与之协同。

## 如何做到不冲突

| 规则 | 做法 |
| --- | --- |
| 不重复 Powertools | 每个模块声明对应的 Powertools 设置项；Powertools 已有同类功能时自动挂起 |
| 不和其他插件打架 | 检测到 agy-beautify、agy-claude-style、context-monitor 等同类插件启用时，自动挂起重叠的模块，面板中说明原因 |
| 不改客户端 | 不修改 `app.asar` 和任何二进制；不写入 Powertools 的文件 |
| 不污染页面 | 只通过 CDP `Runtime.evaluate` 注入；所有节点、类名带 `ptmod-plus-` 前缀；不改宿主 CSS 变量；不做界面翻译（交给 Powertools） |
| 关掉就干净 | 每个模块关闭后零残留，由测试保证 |
| 快捷键不撞车 | 启动时比对 Powertools 和其他模块的快捷键，冲突即提示 |

面板里的「冲突医生」可随时重新扫描。

## 开发

```bash
npm install
npm test        # 184 个测试：框架、各模块（jsdom）、合规扫描
```

目录：`lib/` 框架、`page/runtime.js` 页面运行时、`modules/<id>/` 各模块、`sidecars/plus/` 面板服务、`adapters/dsh/` 子代理适配器。模块编写规范见 [docs/MODULES.md](docs/MODULES.md)，整合思路见 [docs/INTEGRATION_PLAN.md](docs/INTEGRATION_PLAN.md)。

> 目前为 0.1.0 预览版：所有模块都有自动化测试，但依赖的部分原生界面选择器尚未在每个 Antigravity 版本上实机验证。遇到问题欢迎提 Issue。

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

本项目与 Google 无关。

## License

MIT

---

## English

**Agy Enhancer** is a companion plugin for the Google Antigravity 2.0 desktop app. It merges the best ideas from 13 community agy enhancement projects into one plugin, with no duplicated features and no conflicts, and runs side by side with [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools).

- **Built on Powertools.** Anything Powertools already does (UI translation, themes, context/quota rings, usage dashboards, session fork, account switching, Office preview…) is not reimplemented.
- **16 opt-in modules:**
  - auto-compact, cockpit guard (loop breaker and git shadow checkpoints), rewind, scroll keeper, hide on close
  - session insights, agy CLI status line, project icons, sidebar tree and pins, prompt library, DeepSeek Harness subagent adapter
  - model manager, Feishu/WeCom remote control, offline library, fluid motion, Clawd pixel crab, home ASCII ripple
- **Conflict-safe by design:**
  - one CDP injector, prefixed DOM and CSS, and zero residue when a module is disabled;
  - no `app.asar` patching;
  - a built-in conflict doctor suspends modules that overlap Powertools or other installed plugins.

Install:

```bash
git clone https://github.com/paraldaMeta/agy-enhancer.git && cd agy-enhancer && npm run install:local
```

Restart Antigravity and open the "Agy Enhancer" side pane. Requires Node.js ≥ 22.13. Third-party code and licenses are listed in [NOTICE.md](NOTICE.md). MIT licensed; not affiliated with Google.
