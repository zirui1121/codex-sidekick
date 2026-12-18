# Lumi 流光 2.0.0

Windows 桌面工作台、原生深色配色和本地 Codex 插件。最终用户操作见 [使用说明](Lumi-使用说明.md)。

## 编译与安装

使用 Windows x64、PowerShell 7、.NET 8 SDK、.NET Framework 4.x 的 Windows 自带 C# 编译器，以及 Python 3.12 或更新版本。首次还原需要能访问 NuGet 或已有 `Microsoft.Web.WebView2 1.0.2903.40` 缓存。前端资源、图标、着色器与本地字体已包含，普通编译无需 Node.js。

```powershell
pwsh -NoProfile -File .\build.ps1 -OutFile .\Lumi-Setup.exe
```

构建脚本只编译和打包。运行安装器后，它会在当前 Windows 用户的 LocalAppData 下部署程序，用商店版 Codex 的插件命令注册本地市场和插件，并生成桌面快捷方式。原生深色主题在首次安装或从 1.0 升级时备份并写入。安装器支持交互安装、修复与卸载。命令行使用 `/install /silent` 或 `/uninstall /silent`。本地程序与安装器均未作商业代码签名。

```text
Lumi.exe --show          打开或激活完整工作台
Lumi.exe --dashboard     用量分析
Lumi.exe --editor        写作面板
Lumi.exe --background    原生窗口指标条和通知区
Lumi.exe --quit          无运行中任务和未保存草稿时退出
```

## 程序结构

- `lumi/App.cs` 管理单实例、托盘菜单、原生窗口识别和统计降频。`Native.cs` 通过 UI Automation 定位原生编辑器。`Ui.cs`、`Home.cs` 为独立写作面板、指标条和主页摘要。`dash/Dashboard.cs` 是缺少 WebView2 时的轻量后备看板。
- `lumi/GlassWindow.cs` 是 WPF 和 WebView2 宿主。前端只装载本地映射的 `https://lumi.test/index.html`。限定来源和允许的动作，本机文件选择通过系统对话框，外部网址经确认后在默认浏览器打开。窗口处于后台且没有运行任务时降低 WebView2 的内存目标。参考 [WebView2 性能指南](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/performance)。
- `ui/optics.js` 把场景与主要面板合并到一个 WebGL 2 上下文，使用同一张纹理、按圆角轮廓计算的折射方向、不同采样层级和方向性反光。位移、曝光和显示状态稳定后不请求连续帧。`ui/controls.js` 根据前景控件的尺寸缓存位移贴图。设计参考 [Liquid Glass UI](https://liquidglass.onemorethink.dev/docs)。实现使用自有绘制逻辑。
- `ui/app.js`、`chat.js`、`metrics.js`、`settings.js` 负责会话切换、中文输入法与光标、用量和外观。历史按页载入。离开视口的旧回复接近视口后再进行语法高亮和公式排版。消息先按 Markdown 处理并净化，原始 HTML 作为文本。
- `client/service.py` 通过 `client/transport.py` 与随桌面客户端发布的 [Codex App Server](https://learn.chatgpt.com/docs/app-server) 使用标准流通信。只允许当前账户列出的本机会话。工作区写入与只读可切换，额外权限按需确认，不能完整显示的请求默认不授权。普通使用无需开监听端口。
- `client/native_theme.py` 仅通过 Codex 配置接口更改 `desktop.appearanceDarkChromeTheme`，检查其他设置是否保留，并提供有条件还原。
- `stats/stats.py` 以增量方式统计本机日志。`host.py` 读取仅含对话标识和路由类别的状态供原生指标条匹配。`bridge.py` 是插件的本地 MCP 入口，提供面板打开与汇总查询。插件不暴露提交任意消息的 MCP 工具。
- `marketplace` 包含本地市场、插件清单、技能说明和由安装器填入路径的 MCP 模板。安装器源码在 `setup`。

## 验证

```powershell
python -B .\stats\test_stats.py
python -I -B .\tests\loopback.py
pwsh -NoProfile -File .\tests\window.ps1
python -I -B .\tests\loopback.py --window
python -B .\tests\package.py
python -I -B .\check_bridge.py
```

- `loopback.py` 单独创建临时 CODEX_HOME、工作目录及本机回环测试服务。用真实 CLI 和模拟响应验证启动、流式更新、续聊、停止与两个写入端的占用判断。测试不使用账号密钥。测试完成后端口关闭。
- `window.ps1` 编译调试宿主并在屏幕外测试，要求已有 Codex 本地记录和可用模型。检测当前对话时只输出计数。`loopback.py --window` 复用调试程序，在隔离配置下用真实工作台走发送、重开与停止。
- `package.py` 必须在成功执行 `build.ps1` 后运行。测试将安装目标、桌面快捷方式和 Codex 配置重定向到临时目录，用不显示窗口的桩程序代替 Lumi 入口，验证实际注册、升级、卸载及主题恢复。`check_bridge.py` 针对当前用户已安装的版本。
- 运行前端测试需要 Chrome 和 Playwright。`tests/mock.js` 只由测试加载。`gallery.py` 和 `demo.py` 默认使用示例数据，添加 `--aggregate` 才会在预览里显示本机统计汇总。视频脚本需要 FFmpeg。网页映射由浏览器测试拦截，本地源码不直接用 file 协议打开。

```powershell
python -m pip install --target .\lab\qa-lib playwright==1.66.0
python -B .\tests\flow.py
python -B .\tests\edge.py
python -B .\tests\bench.py
python -B .\tests\gallery.py
python -B .\tests\demo.py
```

`bench.py` 在同一浏览器和样式下，对 18 轮、各含 50 行文字和 45 行代码的样本比较完整排版与延迟排版。先预热两轮，再交错执行七组。记录创建 DOM 并同步取得布局的耗时，不含网络、模型生成或原生窗口渲染。

## 可选的素材重建

安装包直接使用 `ui` 中的现成素材。如需重新生成，本机需有 Chrome、Playwright 和 Node.js。

```powershell
python -B .\lab\art.py
python -B .\lab\icon.py
npm install --prefix .\lab --no-save lucide@0.562.0 esbuild@0.27.3 dompurify@3.5.1 highlight.js@11.11.1 katex@0.16.27 marked@18.4.1
node .\lab\vendor.cjs
```

第三方图标、排版库和字体许可随 `ui/vendor/NOTICES.txt` 分发。打包源码不包含用户配置、使用量索引、应用浏览器缓存、会话正文、编译目录和依赖安装目录。
