"""自动更新内核（GitHub Releases 通道 A：便携 zip → PowerShell 自更新）。

协议（docs/update-design.md，2026-12-28 实装，与 vin-mica 同构）：
- 版本源：GitHub Releases，tag = 版本号（``v0.1.0``），资产 ``<App>-v<版本>-win64.zip``
  与 ``<App>-v<版本>-win64.zip.sha256``（与 packaging/build-package.ps1 发布流水线产物同名）；
- 校验：SHA256 必校验（不符即弃，防篡改/截断）；
- 替换：主程序把更新脚本落盘 %TEMP% → 退出 → 脚本等主进程 PID 消亡 → 备份程序文件
  （``data/`` 永不触碰）→ 解压覆盖 exe + ``_internal`` → 重启新版 → 存活确认 →
  清理备份；启动失败自动回滚备份并重启旧版；
- 通道 B（setup.exe 静默升级）待 setup.exe 落地后启用、通道 C（updater.exe）后置，
  均以 ``apply_update`` 为扩展点。

仅标准库（urllib），零新增依赖；开发态（非冻结）只可检查，不可应用。
"""
from __future__ import annotations

import codecs
import hashlib
import json
import os
import re
import subprocess
import threading
import urllib.error
import urllib.request
from pathlib import Path

from .. import config

# ---------- 发布协议常量（与 vin.manifest.json / packaging/build-package.ps1 同步） ----------
APP_NAME = "VIN-Seal"
EXE_NAME = "VIN-Seal.exe"
GITHUB_OWNER = "Vixent-Li"
GITHUB_REPO = "vin-seal"  # 用户已裁定仓库名（2026-12-28）
RELEASES_API = f"https://api.github.com/repos/{GITHUB_OWNER}/{GITHUB_REPO}/releases/latest"
RELEASES_PAGE = f"https://github.com/{GITHUB_OWNER}/{GITHUB_REPO}/releases/latest"
ZIP_SUFFIX = "-win64.zip"

_TEMP_DIR_NAME = "vin-seal-update"
_UA = f"{APP_NAME}-updater"
_TIMEOUT = 15
_CHUNK = 256 * 1024


class UpdateError(RuntimeError):
    """更新流程失败（网络/校验/状态非法），message 可直接展示给用户。"""


# ---------------------------------------------------------------- 运行状态（前端轮询）
_state_lock = threading.Lock()
_state: dict = {
    "phase": "idle",  # idle | downloading | verifying | ready | applying | error
    "received": 0,
    "total": 0,
    "message": "",
    "latest": "",
}
_release_cache: dict | None = None  # check_update 缓存的 release 载荷（下载步骤复用）
_zip_path: Path | None = None  # 已校验更新包位置（apply 前提）


def _set_state(**kwargs) -> None:
    with _state_lock:
        _state.update(kwargs)


def get_state() -> dict:
    with _state_lock:
        return dict(_state)


def _temp_dir() -> Path:
    from tempfile import gettempdir

    path = Path(gettempdir()) / _TEMP_DIR_NAME
    path.mkdir(parents=True, exist_ok=True)
    return path


# ---------------------------------------------------------------- 版本比对（语义化）
def parse_version(raw: object) -> tuple[int, int, int]:
    """宽松解析 'Beta 0.1.0' / 'V0.1.0' / '0.1.0' / '0.1' → (0, 1, 0)（取第一段 x.y.z 数字）。"""
    match = re.search(r"(\d+)\.(\d+)(?:\.(\d+))?", str(raw or ""))
    if not match:
        return 0, 0, 0
    return int(match.group(1)), int(match.group(2)), int(match.group(3) or 0)


def zip_asset_name(latest: object) -> str:
    """资产名按数字版本拼装（与 packaging/build-package.ps1 产物命名一致）。"""
    major, minor, patch = parse_version(latest)
    return f"{APP_NAME}-v{major}.{minor}.{patch}{ZIP_SUFFIX}"


def update_zip_name(latest: object) -> str:
    """轻量更新包（exe + 代码/界面资源，不含字体与运行库）；发布未挂该资产时回退全量包。"""
    major, minor, patch = parse_version(latest)
    return f"{APP_NAME}-v{major}.{minor}.{patch}-update{ZIP_SUFFIX}"


def is_newer(latest: object, current: object = config.APP_SEMVER) -> bool:
    return parse_version(latest) > parse_version(current)


# ---------------------------------------------------------------- 检查更新
def check_update() -> dict:
    """GET releases/latest → 语义化比对。网络失败抛 UpdateError（自动检查静默 / 手动报错）。"""
    global _release_cache
    request = urllib.request.Request(
        RELEASES_API, headers={"User-Agent": _UA, "Accept": "application/vnd.github+json"}
    )
    try:
        with urllib.request.urlopen(request, timeout=_TIMEOUT) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        if exc.code == 403:
            raise UpdateError("GitHub API 限流，请稍后再试") from exc
        if exc.code == 404:
            raise UpdateError("发布仓库尚未公开或无发布记录") from exc
        raise UpdateError(f"GitHub API 返回 {exc.code}") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise UpdateError("网络不可达，无法检查更新") from exc
    except ValueError as exc:
        raise UpdateError("发布信息解析失败") from exc

    tag = str(payload.get("tag_name") or "").strip()
    # 展示名优先用 release 标题（如 "Beta 0.1.0"），回退 tag
    display = str(payload.get("name") or tag).strip() or tag
    zip_name = zip_asset_name(tag) if tag else ""
    assets = [str(a.get("name") or "") for a in payload.get("assets") or []]
    _release_cache = payload
    _set_state(latest=display)
    return {
        "frozen": bool(config.IS_FROZEN),
        "current": config.APP_VERSION,
        "latest": display,
        "has_update": bool(tag) and is_newer(tag),
        "zip_name": zip_name,
        "zip_ready": zip_name in assets,
        "update_zip_name": update_zip_name(tag) if tag else "",
        "update_zip_ready": bool(tag) and update_zip_name(tag) in assets,
        "notes": str(payload.get("body") or ""),
        "page_url": str(payload.get("html_url") or RELEASES_PAGE),
        "published_at": str(payload.get("published_at") or ""),
    }


# ---------------------------------------------------------------- 下载 + SHA256 校验
def _fetch(url: str, dest: Path, on_progress=None) -> None:
    request = urllib.request.Request(url, headers={"User-Agent": _UA})
    with urllib.request.urlopen(request, timeout=60) as resp:
        total = int(resp.headers.get("Content-Length") or 0)
        received = 0
        with open(dest, "wb") as fh:
            while True:
                chunk = resp.read(_CHUNK)
                if not chunk:
                    break
                fh.write(chunk)
                received += len(chunk)
                if on_progress:
                    on_progress(received, total)


def _sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        while True:
            chunk = fh.read(_CHUNK)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def _download_worker() -> None:
    global _zip_path
    try:
        payload = _release_cache or check_update()
        latest = str(payload.get("tag_name") or "").strip()
        if not is_newer(latest):
            raise UpdateError("已是最新版本")
        zip_name = zip_asset_name(latest)
        update_name = update_zip_name(latest)
        assets = {
            str(a.get("name") or ""): str(a.get("browser_download_url") or "")
            for a in payload.get("assets") or []
        }
        # 优先轻量更新包（变更集，下载更小更快）；发布未挂该资产时回退全量包
        chosen = update_name if assets.get(update_name) else zip_name
        if not assets.get(chosen):
            raise UpdateError("发布包尚未上传（缺 zip 资产）")
        sha_name = f"{chosen}.sha256"
        if sha_name not in assets or not assets[sha_name]:
            raise UpdateError("发布包缺少 SHA256 清单（缺 .sha256 资产）")

        workdir = _temp_dir()
        zip_path = workdir / chosen
        sha_path = workdir / sha_name
        for stale in workdir.glob(f"*{ZIP_SUFFIX}"):
            stale.unlink(missing_ok=True)

        _set_state(phase="downloading", received=0, total=0, message="", latest=latest)

        def on_progress(received: int, total: int) -> None:
            _set_state(received=received, total=total)

        _fetch(assets[zip_name], zip_path, on_progress)
        _fetch(assets[sha_name], sha_path)

        _set_state(phase="verifying")
        expected = sha_path.read_text(encoding="ascii", errors="ignore").split()[0].lower()
        actual = _sha256_of(zip_path)
        if not expected or actual != expected:
            zip_path.unlink(missing_ok=True)
            raise UpdateError("SHA256 校验不符，更新包已丢弃")

        _zip_path = zip_path
        _set_state(phase="ready", message=str(zip_path))
    except UpdateError as exc:
        _set_state(phase="error", message=str(exc))
    except (urllib.error.URLError, TimeoutError, OSError, ValueError, IndexError) as exc:
        _set_state(phase="error", message=f"下载失败：{exc}")


def start_download() -> dict:
    """启动后台下载线程（进度经 get_state 轮询）。"""
    state = get_state()
    if state["phase"] in ("downloading", "verifying"):
        return {"started": False, "phase": state["phase"]}
    _set_state(phase="downloading", received=0, total=0, message="")
    threading.Thread(target=_download_worker, daemon=True).start()
    return {"started": True}


# ---------------------------------------------------------------- 应用更新（通道 A 脚本）
_SCRIPT_TEMPLATE = """# {app} auto-update (channel A) - generated by updater.py, do not edit
param(
  [Parameter(Mandatory=$true)][string]$InstallDir,
  [Parameter(Mandatory=$true)][string]$ZipPath,
  [Parameter(Mandatory=$true)][string]$ExeName,
  [Parameter(Mandatory=$true)][int]$AppPid,
  [Parameter(Mandatory=$true)][string]$BackupDir,
  [Parameter(Mandatory=$true)][string]$LogFile
)
$ErrorActionPreference = 'Stop'

# ---- progress splash (visible all the way, so it never looks "done" early) ----
$script:splash = $null
$script:splashLabel = $null
function Show-Splash([string]$Title) {{
  try {{
    Add-Type -AssemblyName System.Windows.Forms | Out-Null
    Add-Type -AssemblyName System.Drawing | Out-Null
    $script:splash = New-Object System.Windows.Forms.Form
    $script:splash.Text = $Title
    $script:splash.Size = New-Object System.Drawing.Size(420, 150)
    $script:splash.StartPosition = 'CenterScreen'
    $script:splash.FormBorderStyle = 'FixedDialog'
    $script:splash.MaximizeBox = $false
    $script:splash.MinimizeBox = $false
    $script:splash.TopMost = $true
    $script:splashLabel = New-Object System.Windows.Forms.Label
    $script:splashLabel.AutoSize = $true
    $script:splashLabel.Location = New-Object System.Drawing.Point(24, 22)
    $script:splashLabel.Text = '...'
    $bar = New-Object System.Windows.Forms.ProgressBar
    $bar.Style = 'Marquee'
    $bar.MarqueeAnimationSpeed = 28
    $bar.Location = New-Object System.Drawing.Point(24, 60)
    $bar.Size = New-Object System.Drawing.Size(368, 16)
    $script:splash.Controls.Add($script:splashLabel)
    $script:splash.Controls.Add($bar)
    $script:splash.Show()
    [System.Windows.Forms.Application]::DoEvents()
  }} catch {{ }}
}}
function Step([string]$Text) {{
  try {{
    if ($script:splash) {{ $script:splashLabel.Text = $Text; $script:splash.Refresh(); [System.Windows.Forms.Application]::DoEvents() }}
  }} catch {{ }}
}}
function Close-Splash {{
  try {{ if ($script:splash) {{ $script:splash.Close(); $script:splash.Dispose(); $script:splash = $null }} }} catch {{ }}
}}

function Log([string]$Message) {{
  "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $Message" | Out-File -FilePath $LogFile -Append -Encoding utf8
}}
function Copy-Program([string]$From, [string]$To) {{
  New-Item -ItemType Directory -Path $To -Force | Out-Null
  Get-ChildItem -LiteralPath $From | Where-Object {{
    $_.Name -ne 'data' -and $_.FullName -ne $BackupDir
  }} | ForEach-Object {{ Copy-Item -LiteralPath $_.FullName -Destination $To -Recurse -Force }}
}}
function Restore-Backup([string]$Backup, [string]$To) {{
  Get-ChildItem -LiteralPath $To | Where-Object {{
    $_.Name -ne 'data' -and $_.FullName -ne $Backup
  }} | Remove-Item -Recurse -Force
  Copy-Program -From $Backup -To $To
}}

Show-Splash '{app} Update'
try {{
  Step 'Waiting for {app} to exit...'
  Log "wait for app pid $AppPid"
  $proc = Get-Process -Id $AppPid -ErrorAction SilentlyContinue
  if ($proc) {{ Wait-Process -Id $AppPid -Timeout 90 -ErrorAction SilentlyContinue }}
  if (Get-Process -Id $AppPid -ErrorAction SilentlyContinue) {{ Log "app did not exit, abort"; Close-Splash; exit 1 }}

  if (Test-Path -LiteralPath $BackupDir) {{ Remove-Item -LiteralPath $BackupDir -Recurse -Force }}
  Step 'Backing up current version...'
  Copy-Program -From $InstallDir -To $BackupDir
  Log "backup done -> $BackupDir"

  Step 'Replacing files (about 1 minute, please keep on)...'
  $stage = Join-Path (Split-Path -Parent $LogFile) 'stage'
  if (Test-Path -LiteralPath $stage) {{ Remove-Item -LiteralPath $stage -Recurse -Force }}
  Expand-Archive -LiteralPath $ZipPath -DestinationPath $stage -Force
  $inner = Get-ChildItem -LiteralPath $stage | Where-Object {{ $_.PSIsContainer }} | Select-Object -First 1
  if (-not $inner) {{ throw "unexpected zip layout" }}
  Copy-Item -Path (Join-Path $inner.FullName '*') -Destination $InstallDir -Recurse -Force
  Log "new files in place"

  Step 'Starting new version...'
  $newProc = Start-Process -FilePath (Join-Path $InstallDir $ExeName) -WorkingDirectory $InstallDir -PassThru
  Step 'Verifying startup...'
  Start-Sleep -Seconds 12
  if ($newProc.HasExited) {{
    Log "new build died, rollback"
    Step 'Update failed - restoring previous version...'
    Restore-Backup -Backup $BackupDir -To $InstallDir
    Start-Process -FilePath (Join-Path $InstallDir $ExeName) -WorkingDirectory $InstallDir
    Log "rollback done, old build restarted"
    Close-Splash
    exit 2
  }}
  Remove-Item -LiteralPath $BackupDir -Recurse -Force
  Remove-Item -LiteralPath $ZipPath -Force -ErrorAction SilentlyContinue
  Log "update success"
  Close-Splash
  exit 0
}} catch {{
  Log "fatal: $($_.Exception.Message)"
  Step 'Update failed - restoring previous version...'
  if (Test-Path -LiteralPath $BackupDir) {{
    Restore-Backup -Backup $BackupDir -To $InstallDir
    Log "rollback attempted"
  }}
  Close-Splash
  exit 1
}}
"""


def apply_update() -> dict:
    """写更新脚本到 %TEMP% 并拉起 PowerShell（隐藏窗口），返回后由前端执行退出链。

    脚本负责：等 PID 消亡 → 备份程序文件（data/ 除外）→ 解压覆盖 → 重启 →
    存活确认 → 清理备份 / 失败回滚。调用方随后必须退出主程序。
    """
    if not config.IS_FROZEN:
        raise UpdateError("开发模式不支持自动更新（仅打包版）")
    if _zip_path is None or not _zip_path.is_file():
        raise UpdateError("更新包未就绪，请先下载")
    workdir = _temp_dir()
    script_path = workdir / "update.ps1"
    log_path = workdir / "update.log"
    # PS5 按 GBK 读无 BOM 脚本会吞多字节字符：必须 UTF-8 带 BOM（工程踩坑记录）
    script_path.write_bytes(codecs.BOM_UTF8 + _SCRIPT_TEMPLATE.format(app=APP_NAME).encode("utf-8"))
    install_dir = config.APP_DIR  # config.py：冻结态 = exe 同级（便携目录）
    backup_dir = install_dir / ".update-backup"
    try:
        subprocess.Popen(
            [
                "powershell.exe",
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-WindowStyle",
                "Hidden",
                "-File",
                str(script_path),
                "-InstallDir",
                str(install_dir),
                "-ZipPath",
                str(_zip_path),
                "-ExeName",
                EXE_NAME,
                "-AppPid",
                str(os.getpid()),
                "-BackupDir",
                str(backup_dir),
                "-LogFile",
                str(log_path),
            ],
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
    except OSError as exc:
        raise UpdateError(f"更新脚本启动失败：{exc}") from exc
    _set_state(phase="applying", message=str(script_path))
    return {"ok": True, "script": str(script_path), "log": str(log_path)}
