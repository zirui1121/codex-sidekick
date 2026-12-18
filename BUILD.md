# 流光 3.6.0 · Codex 原生界面增强源码

[使用说明](Lumi-使用说明.md) 与 [验证记录](Lumi-验证记录.md) 面向使用者。验证记录中的录屏和截图位于交付目录，另行提供。在 Windows x64 上构建。所有运行时代码都在本压缩包内，无需安装 npm 包或 Python 第三方包。

## 环境

- Windows x64、PowerShell 7、.NET Framework 4.x 及其 C# 编译器
- 通过 Windows 正式安装包安装的 Node.js 20+ x64、带 sqlite3 的 Python 3.12+
- 安装及安装器集成测试还需要 Microsoft Store 版 Codex，且开启 `chatgpt-desktop.exe` 应用执行别名。`--busy` 额外需要命令行能找到 `codex`。
- 本次界面实测版本为 `OpenAI.Codex 26.1215.2850.0`。窗口标记、启动别名和 Chromium 接口可能随更新变化。应用结构不匹配时，先从商店原入口正常启动。

## 构建与离线单元测试

在解压后的根目录用 PowerShell 7 执行。

```powershell
.\build.ps1 -OutFile .\release\Lumi-Setup.exe
node --test .\tests\bundle.cjs .\tests\desk.cjs .\tests\clippings.cjs .\tests\learning.cjs .\tests\metrics.cjs
python -B -m unittest discover -s .\stats -p 'test_*.py' -v
python -I -B .\ideas\render.py .\release
python -I -B .\tests\source.py .\release\Lumi-Source.zip
```

`build.ps1` 编译托盘启动器，把运行时文件复制到新建的 `build\app-*`，做 JS 与 Python 语法检查，再调用 `setup\build.ps1` 编译包含载荷的安装器。交付的本地构建未签名。编译器元数据和压缩包时间可能变化，不要求两次编译的可执行文件逐字节相同。`tests\source.py` 只按固定清单打包源码并检查解压内容。

## 直达入口

首次安装默认启用。打开安装器可选择「恢复原入口」或「启用直达」。命令行可在 `/silent` 后任选 `/install`、`/shortcuts`、`/restore-shortcuts`、`/uninstall` 中的一项。两条入口管理命令只对已安装的同一用户目录生效，既不更新外观，也不登记插件或重启应用。恢复原快捷方式不要求商店客户端仍可用。

安装器只处理当前用户桌面和开始菜单 Programs 根目录内命名为 `Codex.lnk` 和 `ChatGPT.lnk` 的文件，以及它生成的旧版桌面图标。确认商店应用标识或已安装的应用路径，排除自定义参数和热键，再备份原始文件。在 `%LOCALAPPDATA%\CodexLumi\shortcuts` 保存备份与校验记录。复原时检查固定路径、原文件摘要和现有快捷方式摘要，若有冲突则保留用户改动。不会写入自动启动、任务栏固定项、商店应用注册或 URI 协议。

`ideas/issues.html` 是离线投票清单，直接打开时使用相对路径读取项目已有的海面素材。`ideas/render.py` 生成内嵌素材的单文件 `Lumi-GitHub.html`。它不在安装器载荷中。原始 GitHub 报告以原帖更新为准。

## 3.6.0 的 Chat 估算和 Dot 支持

- `skin/chat.js` 只在当前 Chat 或 Dot 面板中统计已加载的消息正文。去除编辑框、控件、隐藏分支和重复的嵌套标记，按消息缓存计数。缓存参考值是上一轮提问结束处的相同前缀占本轮输入的比例，已知变更按首个不同的消息截断。1,024 Token 下限仅为本地选择的[参考门槛](https://developers.openai.com/api/docs/guides/prompt-caching/)。看不到服务端的实际缓存、模型窗口、系统提示、推理或多媒体 Token。
- 速度按第一份可测文本到最后一次增加的本地时间差计算。至少需两次增长、400 毫秒、四个新增 Token。后台间隔和静态回放不计。结束时在窗口内最多保留 64 个会话的最近一次速度，依据会话、消息标识与文本指纹校验。暂停、关闭估算、识别到账户变化时清空。对外只增加一个是否需要词表的布尔值，开关与自选参考上限跟随外观偏好。
- `skin/tokens.js` 实现本地 UTF-8 字节对编码，`skin/vocab.cjs` 携带 [OpenAI tiktoken](https://github.com/openai/tiktoken) 的 o200k_base 词表和许可声明。进入需要估算的页面后才传入压缩表并分批建立索引，异常时退回字符估算。每条超过 4,096 UTF-16 单位的长消息会分段，边界附近的结果可能不同。页面上显示的是参考分词结果。
- 默认不需要重新生成词表。若需复现，可把[官方词表](https://openaipublic.blob.core.windows.net/encodings/o200k_base.tiktoken)与 [tiktoken 许可文件](https://github.com/openai/tiktoken/blob/main/LICENSE)放在工作目录外，执行 `python -B tests/vocab.py <词表路径> <许可文件路径>`。脚本先对照[官方校验值](https://github.com/openai/tiktoken/blob/main/tiktoken_ext/openai_public.py)，随后按排名写出长度与字节并压缩。运行时无需 Python 分词依赖或外部网络。
- `skin/dot.js` 和 `skin/dot.css` 在带有 `data-dot-composer` 的原生主输入框生效。消息区域避开顶部头像和底部工具条，补齐原生底部留白差额。用 CSS 自定义高亮显示简单成对星号内的强调文字，不改消息 DOM 的原文。回复串、悬浮窗和隐藏编辑器不单独挂载第二个输入增强。
- 安装 Python Playwright 和 Chrome 后运行 `python -B tests/chat.py` 测四组窗口、中文组合输入、流式测速与对话切换。`--quick` 只测首组，`--shots lab/screens` 可保存离线截图。`python -B tests/stress.py` 构造 240 轮、约 12 万 Token 的聊天，检查连续增长、不可见状态与停用估算后的读取行为。均不需要个人账户。

## 对话工具条与图片

- `skin/extract.js` 与 `skin/runtime.js` 共同判断当前可见原生编辑器。兼容 ChatGPT 的表单、工作会话的表单，以及 ChatGPT Work 沿用 Codex 输入框的新聊天页。已打开的本地会话优先依据对话本身的来源。
- ChatGPT 和 Dot 的窗口内定位与 Codex 的本地 UUID 分离。主机对两者收到空的本地会话标识。用量、额度和任务中的 Codex 读数继续独立显示。
- ChatGPT 的会话字号和书签由当前窗口管理。暂停、重载或识别到账户切换时释放。图号、短名称与选择状态仅随当前输入框存在。手动数字与原附件顺序不一致时，插入的普通文字包含原位置。
- `tests/composer.py` 在离线上下文运行完整界面脚本，使用模拟来源与附件。安装 Python Playwright 和 Chrome 后，执行 `python -X utf8 tests/composer.py`。可加 `--quick` 只测首组，或用 `--shots lab/screens` 保留示例图。测试不会打开用户的真实客户端。

## 题面、图号、公式对照与每轮用量

- `skin/reference.js` 在当前窗口保留一份选段，按需在对话上方留出空间。图片仅复制已解码的画面，最多 2200 × 1800，不保存图片地址或导出像素。切换对话、退出增强或关闭功能都会移除题面。
- `skin/figures.js` 追踪原生图片缩略图的顺序、加载状态与选择。点击插入时再次核对会话、附件、组合输入、草稿内容和光标位置。`skin/extract.js` 也等待编辑器同步选区后再追加。富文本编辑器使用原生纯文本粘贴，普通文本框使用选区插入。验证失败不会自动重试。
- `skin/compare.js` 读取可识别的前一条公式或两段选中源码。利用 MathML 符号及其在分式、上下标中的位置进行序列比较。中间部分超过 175,000 个比较格时，只标记公共首尾之间的不同区间。没有数学证明或远程求解步骤。
- `skin/sidebar.js` 在小窗口卸载侧栏时，只有同一本地对话和仍挂载的同一输入框可以保留可见的题面和公式。恢复侧栏还要匹配原账户控件的标识。跨对话暂存和账户缓存仍会清空。
- `skin/rounds.js` 与 `client/turns.cjs` 只在打开「每轮」或刷新时按需取数。仅匹配已有本地统计中的主会话。以 512 KiB 为块从末尾读最多 128 MiB，跳过不完整的行或大于 64 KiB 的行。优先采用每轮最新累计数据。若无累计值，只有看见起点且逐请求数据完整时才按响应标识去重相加。不会把历史累计值或推理子项再加到总数里。关闭页签或切换对话会取消请求，旧结果不能回填新会话。
- `tests/learning.cjs` 测试四项开关、图号、公式差异、读取边界和过期请求。安装 Python Playwright 和 Chrome 后可运行 `python -B -X utf8 .\tests\learning.py` 检查两种离线页面、多档缩放、变更账户、模拟输入法组合、编辑中移动光标、失效轮次与卸载清理。`--quick` 只跑第一组。

## 选段、传递和公式

- `skin/clippings.js` 和 `skin/clippings.css` 负责选区工具条、分段追问、暂存和确认弹窗。内容仅留在当前渲染窗口的内存中。窗口切换账户时清空，追加前再次核对会话、可见编辑器和输入法状态。只有用户确认才向原生编辑器追加纯文本。发送由用户操作。
- `skin/extract.js` 按正文范围提取文字、代码和公式的原始标注，跳过操作区。新聊天还没有会话标识，只接受用户自己切换且确认时仍是同一个输入框的情况。传递失败后允许手动复制。
- `skin/notation.js` 按需调用本地 `skin/katex.min.js`，仅使用 MathML 输出。禁用可信命令，限制单式长度、展开次数和尺寸，不会修改原消息。参考 [KaTeX 参数](https://katex.org/docs/options) 和 [安全说明](https://katex.org/docs/security)。
- 包内 KaTeX 0.19.1 保留 MIT 许可全文。原始 `dist/katex.min.js` 的 SHA-256 为 `fa140498b8cfc8302cbe5e7cb1bdbc1f952bc38b3fa258ede09e73edbf9a74bc`。加入许可后的文件为 `f11ab599c92c96113f0fc15e1de4d5c98a18f13c4c3adc72dcba4fa0f4e18764`。不需要在线下载脚本或字体。

## 集成测试

选段测试使用 `tests/clippings.html` 模拟两种来源。可选安装 Python Playwright 和 Chrome 后运行 `python -B -X utf8 .\tests\clippings.py`，检查多段选区、输入法组合、同名会话、双向切换、二次确认、保留草稿、复制失败及公式试排。加 `--quick` 只测第一组，或加 `--shots .\lab\shots` 导出模拟界面截图。夹具使用单独的页面和模拟剪贴板，不需要真实账户。

`tests/stream.html` 会在模拟的原生对话里检查跟随与停读、保持选区、主动回到底部、书签定位、连续两次粘贴反馈与退出清理。图片来自本地样例，不访问系统剪贴板。

在 Chrome 或 Edge 中打开 `tests/desk.html`，页面会使用两类原生行标识的模拟数据，验证顶部八个菜单项、来源筛选、同名会话的精确跳转、跨模式入口、账户切换清理、项目区和原生状态的保留。这项测试不需要登录。测试不代表已验证用户的云端历史。`tests/desk.cjs` 覆盖书签、额度、临时减效、并发设置和任务状态，运行时不会请求账户数据。

可先在 Chrome 或 Edge 中打开 `tests/edge.html`。该页面只加载源码包里的 `skin/edge.js`，用离线示例逐项验证输入框彩边、其他控件黑框白光、指针跟随、轻量模式和停用清理。无需打开 Codex 或读写用户数据。它仅检查通用控件行为，实际原生窗口的测试记录见验证文档。

先完成一次构建，再运行以下三条。各自使用独立的临时 Codex 主目录、快捷方式位置、模拟本地应用数据目录及测试版安装器。真实 Codex CLI 负责测试目录里的插件注册和配色读写。不要在安装器正在执行时同时运行两个集成测试。生成的临时档案保存在 `lab` 中，源码打包时自动排除。

```powershell
python -B -X utf8 .\tests\package.py
python -B -X utf8 .\tests\package.py --busy
python -B -X utf8 .\tests\package.py --active
```

三组用例均检查直达与恢复、快捷方式锁冲突、重复安装、同名自定义参数和原文件按字节恢复。默认创建指向当前商店程序路径的测试快捷方式。环境变量 `LUMI_TEST_PACKAGE_LINK` 可选指向一个应用标识为 `OpenAI.Codex_2p2nqsd0c76g0!App` 的 .lnk 文件，测试只改动测试目录中的副本。

`--active` 在临时配置内使用独立的模拟托盘进程，验证 3.x 已运行时的外观文件更新、文件锁冲突回滚、拒绝卸载时保留直达和真实插件设置不变。该分支只在运行组件兼容且已由安装器管理时更新入口、脚本、样式与内置背景纹理，进程内旧版会保留到自然退出。

`--busy` 模拟 2.x 存在未保存的草稿，验证首次迁移保留旧版、旧版退出后下一次升级清理残留以及卸载还原。`check_bridge.py` 只供已经安装 3.x 的用户核对实际插件，会在终端打印最近 7 天的本机汇总。

## 结构与边界

| 路径 | 责任 |
| --- | --- |
| `launcher/Lumi.cs` | 只显示托盘菜单和必要的启动提示，处理同一用户的重复调用，等待用户自己退出已打开的原程序 |
| `client/desktop.cjs` | 调用已注册的原版应用入口，启动本机增量统计。发布版沿用当前用户目录 |
| `client/limits.cjs` | 调用商店包自带的 Codex app-server。只发送初始化和 `account/rateLimits/read`。对读数筛选、节流、过期处理，不落盘 |
| `client/books.cjs` | 在本地校验并原子写入书签。使用会话、轮次与回复标识定位，限制自填名称长度和总数 |
| `skin/sidebar.js`、`skin/conversation.css` | 按原生行标识区分来源，只在最近对话下筛选，保留原生项目、菜单和进度控件。仅在用户点击时切换模式或打开对应标识的会话 |
| `skin/stream.js` | 已完成回复的书签按钮、阅读跟随、图片预览确认、按需短时采样和自动减效 |
| `skin/desk.js`、`skin/desk.css` | 共用的额度、任务和书签面板。任务标题只用于当前窗口显示，跨进程仅传本机会话标识 |
| `client/paint.cjs`、`skin/bundle.cjs` | 通过继承的调试管道匹配主页面，在隔离世界中加载固定的展示逻辑，筛选传入页面的本地统计字段 |
| `skin/runtime.js`、`skin/shell.css` | 识别当前可见的主页和对话、清理隐藏页、布置主界面、支持暂停与恢复 |
| `skin/editor.js` | 读取原生编辑器选区的几何位置，在组字和提交期间平滑移动辅助光标，提供可拖动上沿 |
| `skin/reading.js` | 仅为当前对话的原生回复 Markdown 覆盖字号和间距。宿主将本地 Codex 会话的单独字号写入 `native-reading.json`，恢复 100% 时移除这条偏好 |
| `skin/edge.js` | 复用一个不接收鼠标事件的描边元素。默认黑框与白色局部高光，只有包含可编辑原生消息框的表面使用光谱和模糊发光 |
| `skin/gallery.cjs` | 五个固定场景及其默认值。迁移 3.1 旧值，在多个窗口之间按实际改动合并设置，过滤任意路径和未知字段 |
| `skin/light.js`、`skin/environments.js` | 共享一个限帧 WebGL2 画布，加载当前纹理，计算水面法线、反光、玻璃边缘、光束、极光和指针波纹。隐藏或失焦时停止持续绘制 |
| `skin/*.webp` | 本地背景纹理。启动时只使用包内资源。`skin/panel.jpg` 仅作示例图片 |
| `skin/panel.js`、`skin/panel.css` | 在 Shadow DOM 内展示统计面板、背景单选组、亮度、高光、流速、开关与独立的 Aa 控件 |
| `stats/stats.py`、`watch.py` | 从本机事件日志制作增量索引，保留未写完的行供下次读取。随展示进程退出 |
| `bridge.py`、`marketplace` | 本地插件只提供 `lumi_summary` 和 `lumi_open`。分别用于返回汇总和请求定位原界面 |
| `client/native_theme.py`、`client/transport.py` | 通过 Codex 的本地配置接口备份、应用与恢复深色配色 |
| `setup/Setup.cs` | 检查依赖和安装目录、迁移旧版、注册本地插件、管理界面、卸载及恢复 |
| `setup/Shortcuts.cs` | 识别已安装应用和已知入口，按原始字节备份、替换、回滚、还原快捷方式 |

本次安装器和界面组件为 3.6.0，保留 3.0.0 托盘程序与 MCP 接口。桌面启动后 `native-status.json` 会报告运行中的外观版本。安装器可以在完全退出时重装，也可在 3.x 正运行且依赖一致的情况下更新界面和入口。升级旧版统计模块时校验原文件的 SHA-256，保持 v3 索引格式，只增加可选的完成时间。新程序在下一次启动时读取。安装前核对程序归属、目录与宿主版本，逐项替换，遇到锁定文件时回滚。`--active` 测试可通过 `LUMI_TEST_PRIOR_STATS` 指定原版 3.2.2 的 `stats.py`，额外检验兼容更新。

流光需要一个具备页面执行能力的本机进程间管道。发布代码没有本地 HTTP 调试服务、远程页面脚本入口、录屏功能或管理对话的 RPC。修改展示层时，保留主页面和窗口校验、指令白名单、选区及减少动态效果下的系统光标回退。检查安装包时可使用交付目录的 `SHA256SUMS.txt` 对照。

