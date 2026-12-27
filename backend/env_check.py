"""运行环境自检（SPEC 2.2 裁剪版）：WebView2 Runtime 注册状态探测。

2026-12-28 用户裁定：文档预览引擎整体砍除，原 WPS/Office COM 探测一并移除，
本模块只保留 WebView2 Runtime 检测与静默安装护航（PyWebView 桌面壳必需）。
"""
from __future__ import annotations

import subprocess
from pathlib import Path

# SPEC 2.2 指定的 WebView2 Runtime 固定客户端 GUID
WEBVIEW2_CLIENT_GUID = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
WEBVIEW2_KEY_PATHS = (
    r"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients" + "\\" + WEBVIEW2_CLIENT_GUID,
    r"SOFTWARE\Microsoft\EdgeUpdate\Clients" + "\\" + WEBVIEW2_CLIENT_GUID,
)

_bootstrapper_names = ("MicrosoftEdgeWebView2Bootstrapper.exe",)


def _webview2_version() -> tuple[bool, str | None, str | None]:
    """返回 (是否已安装, 版本号, 命中注册表路径)。"""
    try:
        import winreg
    except ImportError:  # 非 Windows，视为未安装
        return False, None, None

    views = (winreg.KEY_READ | getattr(winreg, "KEY_WOW64_64KEY", 0),
             winreg.KEY_READ | getattr(winreg, "KEY_WOW64_32KEY", 0),
             winreg.KEY_READ)
    for hive, hive_name in ((winreg.HKEY_LOCAL_MACHINE, "HKLM"), (winreg.HKEY_CURRENT_USER, "HKCU")):
        for key_path in WEBVIEW2_KEY_PATHS:
            for view in views:
                try:
                    with winreg.OpenKey(hive, key_path, 0, view) as key:
                        version, _ = winreg.QueryValueEx(key, "pv")
                        if version and version not in ("0.0.0.0", ""):
                            return True, str(version), f"{hive_name}\\{key_path}"
                except OSError:
                    continue
    return False, None, None


def find_bootstrapper() -> Path | None:
    """查找随包携带的 WebView2 引导安装器（可执行文件同级 / backend/assets/ / tools/）。"""
    from . import config

    candidates: list[Path] = [config.APP_DIR, config.ASSETS_DIR, config.APP_DIR / "tools"]
    for directory in candidates:
        for name in _bootstrapper_names:
            candidate = directory / name
            if candidate.is_file():
                return candidate
    return None


def ensure_webview2(auto_install: bool = True) -> dict:
    """确保 WebView2 Runtime（缺失时尝试用随包引导安装器静默安装，SPEC 2.2 第 1 条）。"""
    installed, version, source = _webview2_version()
    report: dict = {
        "ok": installed,
        "version": version,
        "registry_key": source,
        "bootstrapper": None,
        "install_attempted": False,
        "hint": "",
    }
    if installed:
        return report

    bootstrapper = find_bootstrapper()
    report["bootstrapper"] = str(bootstrapper) if bootstrapper else None
    if bootstrapper and auto_install:
        report["install_attempted"] = True
        try:
            # 静默安装失败则回退引导式安装
            result = subprocess.run([str(bootstrapper), "/install", "/silent"], timeout=600)
            if result.returncode != 0:
                subprocess.Popen([str(bootstrapper), "/install"])
        except (OSError, subprocess.SubprocessError) as exc:
            report["hint"] = f"运行安装程序失败：{exc}"
        installed, version, source = _webview2_version()
        report.update(ok=installed, version=version, registry_key=source)
        if installed:
            report["hint"] = "WebView2 Runtime 已安装。"
            return report

    if not report["hint"]:
        report["hint"] = (
            "未检测到 WebView2 Runtime，桌面窗口无法启动。"
            "请安装 Microsoft Edge WebView2 Runtime 后重新启动应用。"
        )
    return report


def run_checks(auto_install: bool = True) -> dict:
    """运行环境自检报表（启动引导阶段调用）。"""
    return {"webview2": ensure_webview2(auto_install=auto_install)}


def format_report(report: dict) -> str:
    wv = report["webview2"]
    lines = ["[env_check] 运行环境自检"]
    if wv["ok"]:
        lines.append(f"  WebView2 Runtime : 已安装（{wv['version']}）")
    else:
        lines.append(f"  WebView2 Runtime : 缺失 → {wv['hint']}")
    return "\n".join(lines)


def main() -> int:
    import sys

    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    report = run_checks()
    print(format_report(report))
    return 0 if report["webview2"]["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
