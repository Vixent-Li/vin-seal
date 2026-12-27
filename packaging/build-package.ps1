<#
.SYNOPSIS
    VIN-Seal 微章打包发布流水线（门禁→冒烟→静态导出→打包→产物校验→zip+SHA256）
.DESCRIPTION
    前置 check:all（字库/字号地板/i18n/着色）→ 业务冒烟 smoke_test.py（46 项）→
    前端静态导出 → PyInstaller onedir + 产物校验（exe / 315 片字库 / 像素字体 / 零外链 / 资源齐备）→
    zip + SHA256 清单 → release/。失败即中止（阻断式）。
.EXAMPLE
    .\packaging\build-package.ps1              # 全流程
    .\packaging\build-package.ps1 -SkipSmoke   # 跳过冒烟（不推荐）
    .\packaging\build-package.ps1 -PackOnly    # 只打包并校验（跳过门禁）
#>
[CmdletBinding()]
param(
    [switch]$SkipSmoke,
    [switch]$PackOnly
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$VenvPy = Join-Path $Root 'backend\.venv\Scripts\python.exe'
$Dist = Join-Path $Root 'dist\VIN-Seal'
$Release = Join-Path $Root 'release'

function Fail([string]$Message) { Write-Host "[build-package][error] $Message" -ForegroundColor Red; exit 1 }

# ---------------------------------------------------------------- 前置
if (-not (Test-Path $VenvPy)) { Fail "缺少 backend\.venv（先执行：python -m venv backend\.venv + pip install -r backend\requirements.txt）" }
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { Fail "缺少 npm（需 Node.js 20+）" }
$manifest = Get-Content (Join-Path $Root 'vin.manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$version = $manifest.version
Write-Host "[build-package] VIN-Seal v$version 开始构建"

# ---------------------------------------------------------------- 门禁 + 冒烟
if (-not $PackOnly) {
    Push-Location (Join-Path $Root 'frontend')
    try {
        npm run build                       # prebuild = check:all，门禁失败即中止
        if ($LASTEXITCODE -ne 0) { Fail "前端门禁 / 构建未通过" }
    } finally { Pop-Location }

    if (-not $SkipSmoke) {
        & $VenvPy (Join-Path $Root 'scripts\smoke_test.py')
        if ($LASTEXITCODE -ne 0) { Fail "业务冒烟未通过" }
    }

    # PyInstaller 为打包工具（不入业务依赖），缺则装进 venv（离线可经代理）
    # 注意：pip 的 stderr 会触发 PS 严格模式，这里放宽容错并用 import 探测
    $oldEAP = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    & $VenvPy -c "import importlib.util,sys; sys.exit(0 if importlib.util.find_spec('PyInstaller') else 1)"
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[build-package] 安装 pyinstaller（打包工具）"
        & $VenvPy -m pip install -q pyinstaller
        if ($LASTEXITCODE -ne 0) {
            & $VenvPy -m pip install -q pyinstaller --proxy http://127.0.0.1:7890
        }
        if ($LASTEXITCODE -ne 0) { $ErrorActionPreference = $oldEAP; Fail "pyinstaller 安装失败" }
    }
    $ErrorActionPreference = $oldEAP

    & $VenvPy -m PyInstaller (Join-Path $PSScriptRoot 'vin-seal.spec') --noconfirm --clean --distpath (Join-Path $Root 'dist') --workpath (Join-Path $Root 'build')
    if ($LASTEXITCODE -ne 0) { Fail "PyInstaller 构建失败" }
}

# ---------------------------------------------------------------- 产物校验（纯校验，零外部依赖）
if (-not (Test-Path (Join-Path $Dist 'VIN-Seal.exe'))) { Fail "产物缺 VIN-Seal.exe" }
$index = Join-Path $Dist '_internal\frontend\out\index.html'
if (-not (Test-Path $index)) { Fail "产物缺前端静态产物" }
foreach ($res in @('_internal\backend\assets\vin-seal.ico', 'vin.manifest.json')) {
    if (-not (Test-Path (Join-Path $Dist $res)) -and -not (Test-Path (Join-Path $Dist "_internal\$res"))) {
        Fail "产物缺资源 $res"
    }
}
$fontsDir = Join-Path $Dist '_internal\frontend\out\fonts'
if (-not (Test-Path (Join-Path $fontsDir 'fonts.manifest.json'))) { Fail "产物缺字库清单 fonts.manifest.json（L1 §1.5 入包含 fonts/）" }
$woff2 = (Get-ChildItem $fontsDir -Recurse -Filter *.woff2).Count
if ($woff2 -ne 315) { Fail "字库切片应 315，实 $woff2" }
$external = Select-String -Path (Get-ChildItem (Join-Path $Dist '_internal\frontend\out') -Filter *.html -Recurse) -Pattern 'https?://' -ErrorAction SilentlyContinue |
    Where-Object { $_.Line -notmatch 'w3\.org|json-schema|github\.com|opensource\.org' }
if ($external) { Fail "产物 HTML 存在外链（L1 零外链）：$($external[0].Line.Trim())" }
Write-Host "[build-package] 产物校验通过：exe + 315 片字库 + 资源齐备 + 零外链"

# ---------------------------------------------------------------- release zip + SHA256
New-Item -ItemType Directory -Force -Path $Release | Out-Null
$zip = Join-Path $Release "VIN-Seal-v$version-win64.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $Root 'dist\VIN-Seal') -DestinationPath $zip
Copy-Item (Join-Path $PSScriptRoot 'install-redist.ps1') (Join-Path $Release 'install-redist.ps1') -Force
$hash = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
Set-Content -Path "$zip.sha256" -Value "$hash  $(Split-Path $zip -Leaf)" -Encoding ascii

# ---------------------------------------------------------------- 轻量更新包（变更集：exe + 代码/界面资源）
# 字体与运行库沿用旧版（合并覆盖语义），体积约为全量包 1/3；依赖大版本变化时该包不发布，更新器自动回退全量包
$UpdStaging = Join-Path $Root 'build\update-staging'
if (Test-Path $UpdStaging) { Remove-Item $UpdStaging -Recurse -Force }
$UpdRoot = Join-Path $UpdStaging 'VIN-Seal'
New-Item -ItemType Directory -Path $UpdRoot -Force | Out-Null
Copy-Item (Join-Path $Dist 'VIN-Seal.exe') $UpdRoot
New-Item -ItemType Directory -Path (Join-Path $UpdRoot '_internal\frontend') -Force | Out-Null
Copy-Item (Join-Path $Dist '_internal\frontend\out') (Join-Path $UpdRoot '_internal\frontend\out') -Recurse -Force
Remove-Item (Join-Path $UpdRoot '_internal\frontend\out\fonts') -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item (Join-Path $Dist '_internal\backend') (Join-Path $UpdRoot '_internal\backend') -Recurse -Force
$updZip = Join-Path $Release "VIN-Seal-v$version-update.zip"
if (Test-Path $updZip) { Remove-Item $updZip -Force }
Compress-Archive -Path (Join-Path $UpdStaging 'VIN-Seal') -DestinationPath $updZip
$updHash = (Get-FileHash $updZip -Algorithm SHA256).Hash.ToLower()
Set-Content -Path "$updZip.sha256" -Value "$updHash  $(Split-Path $updZip -Leaf)" -Encoding ascii

Write-Host ""
Write-Host "[build-package] 完成"
Write-Host "  产物目录 : $Dist"
Write-Host "  发布包   : $zip"
Write-Host "  轻量更新 : $updZip"
Write-Host "  SHA256   : $hash"
Write-Host "  运行前置 : release\install-redist.ps1（WebView2 / VC++ 静默安装，可随包分发）"
exit 0
