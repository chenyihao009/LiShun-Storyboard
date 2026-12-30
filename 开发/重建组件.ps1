$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$build=Join-Path $root '编译结果'
$null=New-Item -ItemType Directory -Path $build -Force
Push-Location -LiteralPath $build
try {
$env:TEMP=$env:TMP=$build
$csc='C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$params=@('/nologo','/target:winexe','/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:System.Web.Extensions.dll','/r:System.Web.dll','/r:Microsoft.CSharp.dll','/codepage:65001')
foreach($f in '理顺分镜.ico','RevealImage.cs','ClipboardFiles.cs','Updater.cs'){Copy-Item -LiteralPath (Join-Path "$root/工作台" $f) -Destination $build}
& $csc @params '/main:RevealImage' '/win32icon:理顺分镜.ico' '/out:理顺分镜.exe' RevealImage.cs ClipboardFiles.cs Updater.cs
if($LASTEXITCODE){throw 'build'}

} finally { Pop-Location }
