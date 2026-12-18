# Lumi · 1.0.0

Windows x64，本机测试环境为 Windows PowerShell、PowerShell 7、.NET 8 SDK、Python 3.12 和商店版 Codex。使用说明见 Guide.md。

## 构建

在解压后的源码根目录使用 PowerShell 7 运行以下命令。编译使用 .NET 8 SDK 和 Windows 内置的 .NET Framework 4.x C# 编译器。

```powershell
./build.ps1 -OutFile ./Lumi-Setup.exe
python ./stats/test_stats.py
dotnet build ./lumi/Lumi.csproj -c Release
```

build.ps1 将 WPF 发布文件与 host.py、bridge.py、stats/stats.py 和 marketplace 打包，生成当前用户安装器。安装器在部署时写入此电脑的 Python 绝对路径，并展开 MCP 配置占位符。请不要直接注册未展开的插件模板。源码不含本机用量缓存。

## 目录

- lumi 包含应用生命周期、前台窗口检测、输入框安全检查、控件、托盘和调试测试。Tests.cs 只编入 Debug。
- dash/Dashboard.cs 提供用量看板。
- stats/stats.py 处理会话日志，stats/test_stats.py 使用模拟数据运行六组回归测试。
- host.py 绑定父进程、后台增量任务和只读路由。bridge.py 实现 stdio MCP 服务。
- marketplace 定义本地插件、技能与工具入口。setup 是安装器源码。
- check_bridge.py 用已安装插件的真实路径测试握手、工具列表和聚合查询。需等待初次统计完成，执行会在 Codex 存在时按用户设置唤起流光。

## 控件检查

在安装且生成本地数据后运行以下命令。导出的概览含本机汇总，请留意分享范围。

```powershell
dotnet build ./lumi/Lumi.csproj -c Debug
$bin = Resolve-Path ./lumi/bin/Debug/net8.0-windows/Lumi.exe
$cache = Join-Path $env:LOCALAPPDATA 'CodexLumi/data/usage.json'
$target = Join-Path $PWD 'preview'
$proc = Start-Process -FilePath $bin -ArgumentList ('--render "' + $target + '" "' + $cache + '" demo') -WindowStyle Hidden -PassThru -Wait
$proc.ExitCode
```

检查会记录前台窗口识别状态、绘制页面，验证光标透明度和位移，并导出写作演示帧。Codex 最小化时可继续做独立渲染，窗口识别会标记为不可用。
