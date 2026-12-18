# 流光 Lumi · Codex 桌面增强

流光是面向 Windows 的非官方桌面增强工具。3.x 在原版 Codex 窗口上增加外观、阅读和写作辅助，不替代原应用。

- **外观与阅读**：深蓝玻璃风格、动态背景、会话字号、阅读跟随和书签。
- **写作与做题**：逐段追问、题面随读、图片编号、公式预览和对照。选段工具只在确认后填入原生输入框，发送仍由你操作。
- **本机用量**：展示 Codex 本地统计和每轮 Token 明细；不会用它替代 ChatGPT 的用量。

## 使用

以 3.5.1 为例：Windows x64、Microsoft Store 版 Codex、Node.js 20+ x64、带 SQLite 的 Python 3.12+。从源码构建另需要 PowerShell 7 与 .NET Framework 4.x/C# 编译器。实测记录对应 OpenAI.Codex 26.1215.2850.0；其他版本未在本次发布准备中复测。

```powershell
.\build.ps1 -OutFile .\release\Lumi-Setup.exe
```

本地构建的安装器未签名。升级导致窗口不兼容时，可用安装器恢复原快捷方式，再从 Microsoft Store 应用原入口启动。完整步骤见[使用说明](Lumi-使用说明.md)与[构建和测试](BUILD.md)。

## 历史版本

查阅[更新记录](CHANGELOG.md)，或在仓库的 Tags 页面切换到对应版本。仓库不包含本机聊天记录、用量数据、应用设置或已安装的 Codex 客户端。
