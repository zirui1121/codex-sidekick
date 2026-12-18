param(
    [Parameter(Mandatory=$true)][string]$Payload,
    [Parameter(Mandatory=$true)][string]$OutFile,
    [string]$Icon
)
$ErrorActionPreference = 'Stop'
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$sourceFile = Join-Path $PSScriptRoot 'Setup.cs'
$inputItem = Get-Item -LiteralPath $Payload
$destination = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutFile)
if ([IO.Path]::GetExtension($destination) -ne '.exe') { throw 'OutFile must end with .exe.' }
if ($inputItem.PSIsContainer -and $destination.StartsWith($inputItem.FullName.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Write OutFile outside the payload.' }
[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination)) | Out-Null
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$tmpZip = Join-Path $PSScriptRoot ('payload-' + [Guid]::NewGuid().ToString('N') + '.zip')
try {
    $zip = $inputItem.FullName
    if ($inputItem.PSIsContainer) {
        if (Get-ChildItem -LiteralPath $zip -Force -Recurse -Attributes ReparsePoint | Select-Object -First 1) { throw 'Payload must not contain links or junctions.' }
        [System.IO.Compression.ZipFile]::CreateFromDirectory($zip,$tmpZip)
        $zip = $tmpZip
    }
    $read = [System.IO.Compression.ZipFile]::OpenRead($zip)
    try {
        $names = $read.Entries | ForEach-Object { $_.FullName.Replace('\','/') }
        foreach ($required in @('Lumi.exe','marketplace/.agents/plugins/marketplace.json','marketplace/plugins/codex-lumi/.mcp.json')) {
            if ($names -notcontains $required) { throw "Payload missing $required" }
        }
    } finally { $read.Dispose() }
    $opts = @('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
        '/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:Microsoft.CSharp.dll',
        '/r:System.IO.Compression.dll','/r:System.Web.Extensions.dll',
        "/out:$destination","/resource:$zip,payload.zip")
    if ($Icon) { $opts += '/win32icon:' + (Get-Item -LiteralPath $Icon).FullName }
    & $csc @opts $sourceFile (Join-Path $PSScriptRoot 'Shortcuts.cs')
    if ($LASTEXITCODE) { throw "Installer build failed (csc exit code $LASTEXITCODE)." }
    Get-Item -LiteralPath $destination
} finally {
    if (Test-Path -LiteralPath $tmpZip -PathType Leaf) { Remove-Item -LiteralPath $tmpZip -Force }
}
