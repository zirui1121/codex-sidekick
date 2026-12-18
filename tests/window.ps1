$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$target=Join-Path $root 'lab/testrun'
$data=Join-Path $root ('lab/check-'+[guid]::NewGuid().ToString('N'))
$null=New-Item $data -ItemType Directory -Force
dotnet publish (Join-Path $root 'lumi/Lumi.csproj') --configuration Debug --output $target --nologo
if($LASTEXITCODE){throw "Build failed"}
foreach($s in @('client/native_theme.py','client/service.py','client/transport.py','client/theme.json','ui')){
  Copy-Item (Join-Path $root $s) $target -Recurse -Force
}
[IO.File]::WriteAllText((Join-Path $target 'python.txt'),(Get-Command python.exe).Source)
$app=Start-Process -FilePath (Join-Path $target 'Lumi.exe') -WindowStyle Hidden -ArgumentList ('--glass-test "'+$data+'"') -PassThru
Write-Host "Window test PID $($app.Id) in $data"
if(!$app.WaitForExit(90000)){Get-Content (Join-Path $data 'result.txt');throw 'Timeout'}
Get-Content (Join-Path $data 'result.txt')
if ($app.ExitCode -ne 0){throw "Host test exit $($app.ExitCode)"}
