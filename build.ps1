param([string]$OutFile=(Join-Path $PSScriptRoot 'Lumi-Setup.exe'))
$ErrorActionPreference='Stop'
$stage=Join-Path $PSScriptRoot ('build\app-'+[Guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($stage) | Out-Null
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$icon=Join-Path $PSScriptRoot 'launcher\lumi.ico'
$src=Join-Path $PSScriptRoot 'launcher\Lumi.cs'
$exe=Join-Path $stage 'Lumi.exe'
& $csc @('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/r:System.Windows.Forms.dll','/r:System.Drawing.dll',"/win32icon:$icon","/out:$exe",$src)
if ($LASTEXITCODE) {throw 'Native launcher compilation failed'}
foreach($f in @('watch.py','bridge.py','stats/stats.py','client/native_theme.py','client/transport.py','client/theme.json')){
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $f) -Destination $stage
}
foreach($f in @('marketplace','skin')){
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $f) -Destination $stage -Recurse
}
$sub=Join-Path $stage 'client'
[IO.Directory]::CreateDirectory($sub) | Out-Null
foreach($f in @('books.cjs','limits.cjs','turns.cjs','paint.cjs','desktop.cjs')){Copy-Item -LiteralPath (Join-Path $PSScriptRoot "client\$f") -Destination $sub}
foreach($f in Get-ChildItem -LiteralPath $stage -Recurse -File -Force){
    if($f.Extension -in '.js','.cjs'){ & node --check $f.FullName; if($LASTEXITCODE){throw "JS check failed for $f"} }
    if($f.Extension -eq '.py'){ & python -I -B -c 'import ast,pathlib,sys; ast.parse(pathlib.Path(sys.argv[1]).read_bytes())' $f.FullName; if($LASTEXITCODE){throw "Python check failed for $f"} }
}
& (Join-Path $PSScriptRoot 'setup/build.ps1') -Payload $stage -OutFile $OutFile -Icon $icon
