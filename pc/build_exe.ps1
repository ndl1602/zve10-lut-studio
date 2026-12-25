$ErrorActionPreference = "Stop"
$ROOT = Split-Path -Parent $PSScriptRoot
$PC   = $PSScriptRoot
$DIST = Join-Path $ROOT "dist"
New-Item -ItemType Directory -Force $DIST | Out-Null

# 1. Generate multi-size Windows .ico from static/icon-512.png
$icoPath = Join-Path $PC "ndlstudio.ico"
$srcPng  = Join-Path $ROOT "static\icon-512.png"
python -c "from PIL import Image; img = Image.open(r'$srcPng').convert('RGBA'); img.save(r'$icoPath', format='ICO', sizes=[(256,256),(128,128),(64,64),(48,48),(32,32),(16,16)])"

# 2. Build lightweight standalone Windows .exe with bundled static/ assets
python -m PyInstaller --noconfirm --onefile --windowed `
  --name "NDLStudio_v3.0_Windows" `
  --icon "$icoPath" `
  --add-data "$ROOT\static;static" `
  --exclude-module tkinter `
  --exclude-module unittest `
  --exclude-module pydoc `
  --distpath "$DIST" `
  --workpath "$PC\build_pyi" `
  --specpath "$PC\build_pyi" `
  "$PC\ndlstudio_pc.py"

$exeOut = Join-Path $DIST "NDLStudio_v3.0_Windows.exe"
if (!(Test-Path $exeOut)) { throw "PyInstaller build failed" }
$sz = [Math]::Round((Get-Item $exeOut).Length / 1MB, 2)
Write-Host "BUILT WINDOWS EXE: $exeOut ($sz MB)"
