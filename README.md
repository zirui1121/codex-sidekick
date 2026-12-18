# 流光 3.2.1 · Codex 原生界面增强源码

[使用说明](Lumi-使用说明.md) 与 [验证记录](Lumi-验证记录.md) 面向使用者。验证记录中的录屏和截图位于交付目录，另行提供。在 Windows x64 上构建。所有运行时代码都在本压缩包内，无需安装 npm 包或 Python 第三方包。

## 环境

- Windows x64、PowerShell 7、.NET Framework 4.x 及其 C# 编译器
- 通过 Windows 正式安装包安装的 Node.js 20+ x64、带 sqlite3 的 Python 3.12+
- 安装及安装器集成测试还需要 Microsoft Store 版 Codex，且开启 `chatgpt-desktop.exe` 应用执行别名。`--busy` 额外需要命令行能找到 `codex`。
- 实测版本为 `OpenAI.Codex 26.1209.5187.0`。窗口标记、启动别名和 Chromium 接口可能随更新变化。应用结构不匹配时，先从原入口正常启动。

## 构建与离线单元测试

在解压后的根目录用 PowerShell 7 执行。

```powershell
.\build.ps1 -OutFile .\release\Lumi-Setup.exe
node --test .\tests\bundle.cjs
python -B -m unittest discover -s .\stats -p 'test_*.py' -v
python -I -B .\tests\source.py .\release\Lumi-Source.zip
```

`build.ps1` 编译托盘启动器，把运行时文件复制到新建的 `build\app-*`，做 JS 与 Python 语法检查，再调用 `setup\build.ps1` 编译包含载荷的安装器。交付的本地构建未签名。编译器元数据和压缩包时间可能变化，不要求两次编译的可执行文件逐字节相同。`tests\source.py` 只按固定清单打包源码并检查解压内容。

## 集成测试

可先在 Chrome 或 Edge 中打开 `tests/edge.html`。该页面只加载源码包里的 `skin/edge.js`，用离线示例逐项验证输入框彩边、其他控件黑框白光、指针跟随、轻量模式和停用清理。无需打开 Codex 或读写用户数据。它仅检查通用控件行为，实际原生窗口的测试记录见验证文档。

先完成一次构建，再运行以下三条。各自使用独立的临时 Codex 主目录、快捷方式位置、模拟本地应用数据目录及测试版安装器。真实 Codex CLI 负责测试目录里的插件注册和配色读写。不要在安装器正在执行时同时运行两个集成测试。生成的临时档案保存在 `lab` 中，源码打包时自动排除。

```powershell
python -B -X utf8 .\tests\package.py
python -B -X utf8 .\tests\package.py --busy
python -B -X utf8 .\tests\package.py --active
```

`--active` 在临时配置内使用独立的模拟托盘进程，验证 3.x 已运行时的外观文件更新、文件锁冲突回滚和真实插件设置不变。该分支只在运行组件兼容且已由安装器管理时更新脚本、样式与内置背景纹理，进程内旧版会保留到自然退出。

`--busy` 模拟 2.x 存在未保存的草稿，验证首次迁移保留旧版、旧版退出后下一次升级清理残留以及卸载还原。`check_bridge.py` 只供已经安装 3.x 的用户核对实际插件，会在终端打印最近 7 天的本机汇总。

## 结构与边界

| 路径 | 责任 |
| --- | --- |
| `launcher/Lumi.cs` | 只显示托盘菜单和必要的启动提示，处理同一用户的重复调用，等待用户自己退出已打开的原程序 |
| `client/desktop.cjs` | 调用已注册的原版应用入口，启动本机增量统计。发布版沿用当前用户目录 |
| `client/paint.cjs`、`skin/bundle.cjs` | 通过继承的调试管道匹配主页面，在隔离世界中加载固定的展示逻辑，筛选传入页面的本地统计字段 |
| `skin/runtime.js`、`skin/shell.css` | 识别当前可见的主页和对话、清理隐藏页、布置主界面、支持暂停与恢复 |
| `skin/editor.js` | 读取原生编辑器选区的几何位置，在组字和提交期间平滑移动辅助光标，提供可拖动上沿 |
| `skin/reading.js` | 仅为当前 UUID 对应的原生回复 Markdown 覆盖字号和间距。宿主将单独字号写入 `native-reading.json`，恢复 100% 时移除这条偏好 |
| `skin/edge.js` | 复用一个不接收鼠标事件的描边元素。默认黑框与白色局部高光，只有包含可编辑原生消息框的表面使用光谱和模糊发光 |
| `skin/gallery.cjs` | 五个固定场景及其默认值。迁移 3.1 旧值，在多个窗口之间按实际改动合并设置，过滤任意路径和未知字段 |
| `skin/light.js`、`skin/environments.js` | 共享一个限帧 WebGL2 画布，加载当前纹理，计算水面法线、反光、玻璃边缘、光束、极光和指针波纹。隐藏或失焦时停止持续绘制 |
| `skin/*.webp` | 本地背景纹理。启动时只使用包内资源。`skin/panel.jpg` 仅作示例图片 |
| `skin/panel.js`、`skin/panel.css` | 在 Shadow DOM 内展示统计面板、背景单选组、亮度、高光、流速、开关与独立的 Aa 控件 |
| `stats/stats.py`、`watch.py` | 从本机事件日志制作增量索引，保留未写完的行供下次读取。随展示进程退出 |
| `bridge.py`、`marketplace` | 本地插件只提供 `lumi_summary` 和 `lumi_open`。分别用于返回汇总和请求定位原界面 |
| `client/native_theme.py`、`client/transport.py` | 通过 Codex 的本地配置接口备份、应用与恢复深色配色 |
| `setup/Setup.cs` | 检查依赖和安装目录、迁移旧版、注册本地插件与桌面快捷方式、卸载及恢复 |

本次外观与安装器版本为 3.2.1，保持 3.0.0 托盘程序与 MCP 接口。旧开关字段 `spectrum` 仍控制全部悬停描边。桌面启动后 `native-status.json` 会报告运行中的外观版本。安装器可以在完全退出时重装，也可在 3.x 正运行且依赖一致的情况下只替换本地界面文件。操作前核对程序归属、目录与宿主版本，逐项替换，遇到锁定文件时回滚。

流光需要一个具备页面执行能力的本机进程间管道。发布代码没有本地 HTTP 调试服务、远程页面脚本入口、录屏功能或管理对话的 RPC。修改展示层时，保留主页面和窗口校验、指令白名单、选区及减少动态效果下的系统光标回退。检查安装包时可使用交付目录的 `SHA256SUMS.txt` 对照。

