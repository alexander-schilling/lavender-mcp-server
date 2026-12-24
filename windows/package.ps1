$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
$release = Join-Path $root '.release'
$exe = Join-Path $PSScriptRoot 'bin/lavender-window.exe'
if (-not (Test-Path -LiteralPath $exe)) { throw 'Run windows/build.cmd first' }
$folder = Join-Path $release 'lavender-window'
[IO.Directory]::CreateDirectory((Join-Path $folder 'bin')) | Out-Null
$files = @('README.md', 'capture.mjs', 'bridge.mjs', 'build.cmd', 'capture.cpp', 'bin/lavender-window.exe')
foreach ($file in $files) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination (Join-Path $folder $file) -Force
}
Copy-Item -LiteralPath (Join-Path $root 'LICENSE') -Destination $folder -Force
$archive = Join-Path $release "lavender-window-$version.zip"
Compress-Archive -LiteralPath $folder -DestinationPath $archive -Force -CompressionLevel Optimal
$hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
[IO.File]::WriteAllText("$archive.sha256", $hash + '  ' + [IO.Path]::GetFileName($archive) + "`n")
Write-Output "Prepared $archive"
