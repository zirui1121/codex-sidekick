param([string]$OutFile=(Join-Path $PSScriptRoot 'Lumi-Setup.exe'))
$ErrorActionPreference='Stop'
$stage=Join-Path $PSScriptRoot ('build\app-'+[Guid]::NewGuid().ToString("N"))
dotnet publish (Join-Path $PSScriptRoot 'lumi/Lumi.csproj') -c Release -o $stage --nologo
if ($LASTEXITCODE) { throw 'dotnet failed' }
Get-ChildItem -LiteralPath $stage -File -Filter "Microsoft.Web.WebView2.*.xml" | Remove-Item
foreach ($relative in @('host.py','bridge.py','stats/stats.py','marketplace','ui','client/service.py','client/native_theme.py','client/transport.py','client/theme.json')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $relative) -Destination $stage -Recurse
}
& (Join-Path $PSScriptRoot 'setup/build.ps1') -Payload $stage -OutFile $OutFile -Icon (Join-Path $PSScriptRoot 'lumi/lumi.ico')
