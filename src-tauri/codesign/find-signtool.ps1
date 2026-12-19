# Devuelve la ruta de signtool.exe del Windows SDK más reciente.
$sdkBin = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin" -Directory |
    Where-Object { Test-Path (Join-Path $_.FullName "x64\signtool.exe") } |
    Sort-Object { [version]$_.Name } |
    Select-Object -Last 1
if (-not $sdkBin) { throw "No se encontró signtool.exe (Windows SDK)." }
Join-Path $sdkBin.FullName "x64\signtool.exe"
