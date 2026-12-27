<#
.SYNOPSIS
    VIN-Mica 运行库预检与静默安装（WebView2 Runtime / VC++ 2015-2022 x64）。
.DESCRIPTION
    检测本机 WebView2 运行时与 VC++ x64 运行库；缺失时从 redist/ 静默安装。
    安装包二进制不入库（VINLAB redist/* gitignore）：文件名与 VINLAB redist/README.md 清单一致——
      MicrosoftEdgeWebView2RuntimeInstallerX64.exe  (/silent /install)
      VC_redist.x64.exe                              (/install /quiet /norestart)
    安装包查找顺序：-RedistDir 参数 → 本脚本同目录（发布包形态）→ VINLAB 工作区 redist/。
.EXAMPLE
    .\install-redist.ps1                # 检测并静默安装缺失项（建议管理员）
    .\install-redist.ps1 -CheckOnly     # 只检测不安装
#>
[CmdletBinding()]
param(
    [switch]$CheckOnly,
    [string]$RedistDir = ''
)

$ErrorActionPreference = 'Stop'

function Test-WebView2 {
    $keys = @(
        'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
        'HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
        'HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
    )
    foreach ($key in $keys) {
        try {
            $pv = (Get-ItemProperty $key -ErrorAction Stop).pv
            if ($pv -and $pv -ne '0.0.0.0') { return $true }
        } catch { }
    }
    return $false
}

function Test-VcRedist {
    try {
        $p = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64' -ErrorAction Stop
        return ($p.Installed -eq 1 -and [version]$p.Version -ge [version]'14.30')
    } catch { return $false }
}

function Resolve-RedistFile([string]$Name) {
    $candidates = @()
    if ($RedistDir) { $candidates += $RedistDir }
    $candidates += $PSScriptRoot
    $candidates += (Join-Path (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))) 'redist')
    foreach ($dir in $candidates) {
        $path = Join-Path $dir $Name
        if ($dir -and (Test-Path $path)) { return $path }
    }
    return $null
}

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$need = @()

$wv2 = Test-WebView2
$vc = Test-VcRedist
Write-Host "[redist] WebView2 Runtime : $(if ($wv2) { '已安装' } else { '缺失' })"
Write-Host "[redist] VC++ x64 运行库   : $(if ($vc) { '已安装' } else { '缺失' })"
if (-not $wv2) { $need += 'WebView2' }
if (-not $vc) { $need += 'VcRedist' }

if ($need.Count -eq 0) { Write-Host "[redist] 运行库齐备，无需安装"; exit 0 }
if ($CheckOnly) { Write-Host "[redist] -CheckOnly：跳过安装，缺失项 = $($need -join ', ')"; exit 2 }

if (-not $isAdmin) { Write-Host "[redist] 提示：非管理员会话，安装器可能触发 UAC 提升" }

foreach ($item in $need) {
    if ($item -eq 'WebView2') {
        $exe = Resolve-RedistFile 'MicrosoftEdgeWebView2RuntimeInstallerX64.exe'
        if (-not $exe) { Write-Host "[redist][error] 缺 MicrosoftEdgeWebView2RuntimeInstallerX64.exe（放 redist/ 或本脚本同目录）"; exit 1 }
        Write-Host "[redist] 静默安装 WebView2 Runtime ..."
        Start-Process -FilePath $exe -ArgumentList '/silent', '/install' -Wait
    } else {
        $exe = Resolve-RedistFile 'VC_redist.x64.exe'
        if (-not $exe) { Write-Host "[redist][error] 缺 VC_redist.x64.exe（放 redist/ 或本脚本同目录）"; exit 1 }
        Write-Host "[redist] 静默安装 VC++ x64 运行库 ..."
        Start-Process -FilePath $exe -ArgumentList '/install', '/quiet', '/norestart' -Wait
    }
}

$wv2 = Test-WebView2; $vc = Test-VcRedist
Write-Host "[redist] 复检：WebView2 $(if ($wv2) { 'OK' } else { 'FAIL' }) / VC++ $(if ($vc) { 'OK' } else { 'FAIL' })"
exit $(if ($wv2 -and $vc) { 0 } else { 1 })
