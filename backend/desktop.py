"""PyWebView 桌面窗口（微章 VIN-Seal，SPEC 2.1 / 家族骨架 universal-standards §8）。

- 启动前环境自检（WebView2 Runtime，SPEC 2.2 裁剪版：预览砍除后不再探测办公套件）；
- 后台守护线程跑 FastAPI + uvicorn（127.0.0.1 监听，控制台托管时用固定端口）；
- 原生交互桥（js_api）：SAVE_DIALOG / FOLDER_DIALOG 原生对话框、explorer.exe
  打开底层归档目录、附件「另存为」（预览砍除后唯一的附件取回通道）；
- 关闭事件：先走前端退出确认对话框，确认后才真正退出。

用法：
    .venv\\Scripts\\python.exe main.py              # 开发态（cwd = backend/）
    VIN-Seal.exe                                   # 冻结态
"""
from __future__ import annotations

import argparse
import os
import shutil
import socket
import sys
import threading
import time
from pathlib import Path

from . import config
from .env_check import format_report, run_checks
from .services import passphrase as passphrase_svc

APP_TITLE = "微章 VIN-Seal"
WINDOW_WIDTH, WINDOW_HEIGHT = 1360, 860
MIN_WIDTH, MIN_HEIGHT = 1100, 680

# 托盘句柄（退出时统一收尾，保证前后端一块退）
_tray_icon = None


def _find_free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _manifest_backend_port() -> int:
    """监听端口以 vin.manifest.json ports.backend 为唯一事实源（缺省 8102）。"""
    try:
        import json

        manifest = json.loads((Path(__file__).resolve().parents[1] / "vin.manifest.json").read_text(encoding="utf-8"))
        return int(manifest.get("ports", {}).get("backend") or 8102)
    except Exception:  # noqa: BLE001
        return 8102


def _install_console_fallback() -> None:
    """窗口模式（console=False）下 sys.stdout/stderr 为 None：print 会炸，
    uvicorn 日志格式化还要摸 isatty()（本次产物探活抓到的真凶）。补落盘写手兜底。"""

    class _Sink:
        def __init__(self, path: Path) -> None:
            self._fh = path.open("a", encoding="utf-8", errors="replace")

        def write(self, s: str) -> int:
            try:
                self._fh.write(s)
                self._fh.flush()
            except Exception:  # noqa: BLE001
                pass
            return len(s)

        def flush(self) -> None:
            try:
                self._fh.flush()
            except Exception:  # noqa: BLE001
                pass

        def isatty(self) -> bool:
            return False

        def reconfigure(self, **_kwargs) -> None:  # 兼容 main() 的 stdout 重编码守卫
            pass

    config.ensure_dirs()
    if sys.stdout is None:
        sys.stdout = _Sink(config.DATA_DIR / "console.log")
    if sys.stderr is None:
        sys.stderr = _Sink(config.DATA_DIR / "console.log")


def _install_crash_log() -> None:
    """窗口模式无控制台：崩溃兜底落盘（data/crash-*.log）+ 系统错误框（微刻 M6 同款防线）。"""
    import datetime as _dt
    import threading as _th
    import traceback

    def _dump(kind: str, exc: BaseException) -> None:
        try:
            config.ensure_dirs()
            log = config.DATA_DIR / f"crash-{_dt.datetime.now():%Y%m%d-%H%M%S}.log"
            log.write_text(
                "".join(traceback.format_exception(type(exc), exc, exc.__traceback__)),
                encoding="utf-8",
            )
        except Exception:  # noqa: BLE001
            pass
        _show_error("微章 运行异常", f"{kind}：{exc}\n\n详细信息已落盘 data/crash-*.log")

    def _hook(args) -> None:
        _dump("后台线程异常", args.exc_value or Exception(args.exc_value))

    sys.excepthook = lambda t, e, tb: _dump("主循环异常", e)
    _th.excepthook = _hook


def _show_error(title: str, text: str) -> None:
    """冻结态无控制台，关键错误用原生 MessageBox 兜底。"""
    try:
        import ctypes

        ctypes.windll.user32.MessageBoxW(None, text, title, 0x10)  # MB_ICONERROR
    except Exception:  # noqa: BLE001
        print(f"[{title}] {text}", file=sys.stderr)


# ==================== 原生 Windows 对话框（SAVE_DIALOG / FOLDER_DIALOG）====================

def _dialog_save_path(default_name: str) -> str | None:
    """原生『另存为』路径选择对话框（优先 PyWebView SAVE_DIALOG，异常时回退 comdlg32）。"""
    import webview
    from webview import FileDialog

    window = (webview.windows or [None])[0]
    if window is not None:
        try:
            result = window.create_file_dialog(FileDialog.SAVE, save_filename=default_name or "untitled")
            if result:
                return str(result[0])
            return None
        except Exception:  # noqa: BLE001 - MTA 线程下 WinForms 对话框可能拒绝，回退原生 API
            pass
    return _ctypes_save_path(default_name)


def _dialog_folder(title: str = "请选择目标文件夹") -> str | None:
    """原生文件夹选择对话框（优先 PyWebView FOLDER_DIALOG，异常时回退 SHBrowseForFolder）。"""
    import webview
    from webview import FileDialog

    window = (webview.windows or [None])[0]
    if window is not None:
        try:
            result = window.create_file_dialog(FileDialog.FOLDER)
            if result:
                return str(result[0])
            return None
        except Exception:  # noqa: BLE001
            pass
    return _ctypes_folder(title)


def _ctypes_save_path(default_name: str) -> str | None:
    import ctypes
    from ctypes import wintypes

    class OPENFILENAMEW(ctypes.Structure):
        _fields_ = [
            ("lStructSize", wintypes.DWORD),
            ("hwndOwner", wintypes.HWND),
            ("hInstance", wintypes.HINSTANCE),
            ("lpstrFilter", wintypes.LPCWSTR),
            ("lpstrCustomFilter", wintypes.LPWSTR),
            ("nMaxCustFilter", wintypes.DWORD),
            ("nFilterIndex", wintypes.DWORD),
            ("lpstrFile", wintypes.LPWSTR),
            ("nMaxFile", wintypes.DWORD),
            ("lpstrFileTitle", wintypes.LPWSTR),
            ("nMaxFileTitle", wintypes.DWORD),
            ("lpstrInitialDir", wintypes.LPCWSTR),
            ("lpstrTitle", wintypes.LPCWSTR),
            ("Flags", wintypes.DWORD),
            ("nFileOffset", wintypes.WORD),
            ("nFileExtension", wintypes.WORD),
            ("lpstrDefExt", wintypes.LPCWSTR),
            ("lCustData", wintypes.LPARAM),
            ("lpfnHook", wintypes.LPVOID),
            ("lpTemplateName", wintypes.LPCWSTR),
            ("pvReserved", wintypes.LPVOID),
            ("dwReserved", wintypes.DWORD),
            ("FlagsEx", wintypes.DWORD),
        ]

    buf = ctypes.create_unicode_buffer(1024)
    buf.value = default_name or ""
    ofn = OPENFILENAMEW()
    ofn.lStructSize = ctypes.sizeof(OPENFILENAMEW)
    ofn.lpstrFilter = "所有文件 (*.*)\x00*.*\x00\x00"
    ofn.lpstrFile = ctypes.cast(buf, wintypes.LPWSTR)
    ofn.nMaxFile = len(buf)
    ofn.lpstrTitle = "另存为"
    ofn.Flags = 0x00000002 | 0x00000004 | 0x00080000  # OVERWRITEPROMPT | PATHMUSTEXIST | NOCHANGEDIR
    if ctypes.windll.comdlg32.GetSaveFileNameW(ctypes.byref(ofn)):
        return buf.value or None
    return None


def _ctypes_folder(title: str) -> str | None:
    import ctypes
    from ctypes import wintypes

    class BROWSEINFOW(ctypes.Structure):
        _fields_ = [
            ("hwndOwner", wintypes.HWND),
            ("pidlRoot", ctypes.c_void_p),
            ("pszDisplayName", wintypes.LPWSTR),
            ("lpszTitle", wintypes.LPCWSTR),
            ("ulFlags", wintypes.c_uint),
            ("lpfn", ctypes.c_void_p),
            ("lParam", wintypes.LPARAM),
            ("iImage", ctypes.c_int),
        ]

    display = ctypes.create_unicode_buffer(260)
    info = BROWSEINFOW()
    info.pszDisplayName = ctypes.cast(display, wintypes.LPWSTR)
    info.lpszTitle = title
    info.ulFlags = 0x00000040 | 0x00000001  # NEWDIALOGSTYLE | RETURNONLYFSDIRS
    pidl = ctypes.windll.shell32.SHBrowseForFolderW(ctypes.byref(info))
    if not pidl:
        return None
    try:
        path_buf = ctypes.create_unicode_buffer(1024)
        if ctypes.windll.shell32.SHGetPathFromIDW(pidl, path_buf):
            return path_buf.value or None
        return None
    finally:
        ctypes.windll.ole32.CoTaskMemFree(pidl)


# ==================== 系统托盘（最小化到任务栏 / 双击或菜单恢复 / 菜单退出全退） ====================

def _show_window(window) -> None:
    try:
        window.show()
        window.restore()
    except Exception:  # noqa: BLE001
        pass


def _quit_from_tray(_window) -> None:
    """托盘菜单退出：走统一退出链（窗口 + 托盘 + 服务线程一块收）。"""
    NativeBridge.exit_confirmed = True
    threading.Thread(target=NativeBridge._shutdown_app, daemon=True).start()


def _start_tray(window) -> None:
    """启动托盘图标（双击/默认项=回主界面；退出=前后端同退）。依赖缺失时静默降级为纯窗口模式。"""
    global _tray_icon
    try:
        import pystray
        from PIL import Image
    except Exception:  # noqa: BLE001
        return
    icon_path = config.ASSETS_DIR / "vin-seal.ico"
    try:
        image = Image.open(icon_path).convert("RGBA") if icon_path.is_file() else Image.new("RGBA", (64, 64))
    except Exception:  # noqa: BLE001
        image = Image.new("RGBA", (64, 64))
    menu = pystray.Menu(
        pystray.MenuItem("显示主界面", lambda: _show_window(window), default=True),
        pystray.MenuItem("退出", lambda: _quit_from_tray(window)),
    )
    _tray_icon = pystray.Icon("vin-seal", image, APP_TITLE, menu)
    _tray_icon.run_detached()


# ==================== PyWebView js_api 原生交互桥 ====================

class NativeBridge:
    """暴露给前端 window.pywebview.api（返回值须 JSON 可序列化）。"""

    def app_info(self) -> dict:
        return {
            "app": "VIN-Seal",
            "version": config.APP_VERSION,
            "title": APP_TITLE,
            "data_dir": str(config.DATA_DIR),
            "db_path": str(config.DB_PATH),
            "archive_dir": str(config.ARCHIVE_DIR),
            "default_export_dir": str(config.APP_DIR / "exports"),
            "encrypted": True,
            "cipher": "SQLCipher AES-256",
            "passphrase_is_default": passphrase_svc.is_default(),
        }

    def open_archive_dir(self) -> dict:
        """打开底层物理存档目录（调用 explorer.exe，SPEC 6.1.4）。"""
        import subprocess

        target = config.ARCHIVE_DIR
        target.mkdir(parents=True, exist_ok=True)
        try:
            subprocess.Popen(["explorer.exe", str(target)])
        except OSError as exc:
            return {"ok": False, "error": str(exc)}
        return {"ok": True, "path": str(target)}

    def pick_save_path(self, default_name: str = "untitled") -> str | None:
        """原生『另存为』路径选择对话框（SAVE_DIALOG），取消返回 None。"""
        return _dialog_save_path(str(default_name or "untitled"))

    def pick_folder(self, title: str = "请选择目标文件夹") -> str | None:
        """原生文件夹选择对话框（FOLDER_DIALOG），取消返回 None。"""
        return _dialog_folder(str(title or "请选择目标文件夹"))

    def save_attachment(self, attachment_id: int) -> dict:
        """附件『另存为』：原生保存对话框 + 复制到目标位置（源文件不动，回收站机制不破坏）。

        2026-12-28 预览引擎砍除后，这是附件取回的唯一通道（产品裁定）。
        """
        from . import db
        from .services import file_lifecycle as fl

        try:
            aid = int(attachment_id)
        except (TypeError, ValueError):
            return {"ok": False, "error": "attachment_id 非法"}
        conn = db.connect()
        try:
            row = conn.execute(
                "SELECT original_filename, rel_path, status FROM attachments WHERE id = ?", (aid,)
            ).fetchone()
        finally:
            conn.close()
        if row is None:
            return {"ok": False, "error": "附件不存在"}
        if row["status"] == "purged":
            return {"ok": False, "error": "该文件已进归档站，无法保存"}

        src = fl.Storage.from_config().abspath(row["rel_path"])
        if not Path(src).is_file():
            return {"ok": False, "error": "物理文件缺失（数据库与文件系统不一致）"}

        dest_str = _dialog_save_path(row["original_filename"])
        if not dest_str:
            return {"ok": False, "cancelled": True}
        dest = Path(dest_str)
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dest)  # 复制不搬移，源文件受回收站机制保护
        return {"ok": True, "saved_path": str(dest)}

    def export_package(self, dest_dir: str | None = None) -> dict:
        """导出明文数据库 + 附件归档包（FOLDER_DIALOG 选目标 + sqlcipher_export 导明文）。"""
        from .services import exporter

        target = (dest_dir or "").strip()
        if not target:
            picked = _dialog_folder("选择导出的目标文件夹")
            if not picked:
                return {"ok": False, "cancelled": True}
            target = picked
        try:
            return exporter.export_package(Path(target))
        except Exception as exc:  # noqa: BLE001 - 导出失败原因原样前置给用户
            return {"ok": False, "error": str(exc)}

    # ---- 对话框 UI 交互桥（替代原生菜单 / 原生退出确认弹窗）----

    exit_confirmed = False

    def env_report(self) -> dict:
        """运行环境自检（WebView2），供对话框《环境自检》页渲染。"""
        report = run_checks(auto_install=False)
        report["text"] = format_report(report)
        return report

    def exit_app(self) -> dict:
        """用户在对话框退出确认后调用。

        背景：pywebview 的 evaluate_js/destroy 不能在同步 Invoke（UI 线程）
        里等待返回值/完成，js_api 回调在 FormClosing 直接占用 UI 线程会互相
        死等导致"未响应"。因此此处置位标志、把关闭动作丢到后台线程异步执行。
        """
        self.exit_confirmed = True
        threading.Thread(target=self._shutdown_app, daemon=True).start()
        return {"ok": True}

    def hide_to_tray(self) -> dict:
        """最小化到任务栏托盘（关闭行为 = tray 时由前端调用；托盘图标可唤回主界面）。"""
        try:
            import webview

            window = (webview.windows or [None])[0]
            if window is not None:
                window.hide()
            return {"ok": True}
        except Exception as exc:  # noqa: BLE001
            return {"ok": False, "error": str(exc)}

    @staticmethod
    def _shutdown_app() -> None:
        time.sleep(0.2)  # 等 js_bridge 返回值落地后再动手
        try:
            import webview

            window = (webview.windows or [None])[0]
            if window is not None:
                window.destroy()
        except Exception:  # noqa: BLE001
            pass
        try:
            if _tray_icon is not None:
                _tray_icon.stop()
        except Exception:  # noqa: BLE001
            pass
        time.sleep(3)  # 留出关闭响应时间；强制退出保底验证过无数据损坏
        os._exit(0)


# ==================== 本地服务（FastAPI + uvicorn 守护线程）====================

def _start_server(port: int):
    import uvicorn

    from .app import create_app

    app = create_app()

    def _run() -> None:
        try:
            server.run()
        except BaseException as exc:  # noqa: BLE001 - 冻结态线程必须落盘取证
            import traceback

            try:
                config.ensure_dirs()
                (config.DATA_DIR / "server-err.log").write_text(
                    "".join(traceback.format_exception(type(exc), exc, exc.__traceback__)),
                    encoding="utf-8",
                )
            except Exception:  # noqa: BLE001
                pass

    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=_run, name="vin-seal-uvicorn", daemon=True)
    thread.start()
    return server, thread


def _request_exit(window) -> None:
    """窗口关闭按钮被按下后，向前端对话框请求退出确认（原生 MessageBox 备选）。"""
    window.evaluate_js("window.dispatchEvent(new Event('vin-seal:request-exit'))")


# 本地化（原生文件对话框按钮 / 文件选择器 / 退出确认对话框标题）
LOCALIZATION = {
    "global.ok": "确定",
    "global.cancel": "取消",
    "global.saveFile": "保存文件",
    "windows.fileFilter.allFiles": "所有文件",
}


# ==================== 入口 ====================

def main(argv: list[str] | None = None) -> int:
    _install_console_fallback()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    _install_crash_log()

    parser = argparse.ArgumentParser(prog="VIN-Seal", description="微章（合同与单据全生命周期管理器）")
    parser.add_argument("--port", type=int, default=0, help="指定服务端口（默认取 vin.manifest.json ports.backend）")
    args = parser.parse_args(argv)

    report = run_checks(auto_install=True)
    print(format_report(report))

    # 路径锚定自检：用户数据目录必须锚定在可执行文件/项目同级（冻结态），开发态为项目根
    if config.IS_FROZEN:
        exe_dir = Path(sys.executable).resolve().parent
        assert config.APP_DIR == exe_dir, f"用户目录锚定错误：{config.APP_DIR} != {exe_dir}"
        assert config.DATA_DIR.parent == exe_dir, f"DATA_DIR 必须位于 exe 同级：{config.DATA_DIR}"
    print(f"[paths] APP_DIR={config.APP_DIR}")
    print(f"[paths] DATA_DIR={config.DATA_DIR}（用户数据，锚定 exe/项目同级）")
    print(f"[paths] RESOURCE_DIR={config.RESOURCE_DIR}（静态资源）")

    from .app import init_database

    init_database()

    port = args.port if args.port > 0 else _manifest_backend_port()
    try:
        server, _thread = _start_server(port)
    except Exception as exc:  # noqa: BLE001 - 冻结态可见兜底
        _install_crash_log()
        _show_error("微章 服务启动失败", f"{exc}")
        raise
    url = f"http://127.0.0.1:{port}/"
    print(f"VIN-Seal backend listening on {url}")

    if not report["webview2"]["ok"]:
        _show_error("微章 环境自检", report["webview2"]["hint"])
        return 2

    try:
        import webview
    except ImportError:
        _show_error("微章 启动失败", "缺少 pywebview 依赖，无法打开桌面窗口。")
        return 3

    icon = config.ASSETS_DIR / "vin-seal.ico"
    bridge = NativeBridge()
    window = webview.create_window(
        APP_TITLE,
        url,
        js_api=bridge,
        width=WINDOW_WIDTH,
        height=WINDOW_HEIGHT,
        min_size=(MIN_WIDTH, MIN_HEIGHT),
    )

    def _cleanup() -> None:
        try:
            server.should_exit = True
        except Exception:  # noqa: BLE001
            pass

    def _on_closing():
        """关闭事件：未确认退出时拦下，转为前端对话框退出确认流程。

        背景（同 exit_app）：回调跑在 UI 线程（FormClosing 窗口），
        evaluate_js 会同步等待 JS 返回值，故请求动作丢线程执行。
        """
        if bridge.exit_confirmed:
            return True
        threading.Thread(target=_request_exit, args=(window,), daemon=True).start()
        return False  # 返回 False = 取消本次关闭

    window.events.closing += _on_closing
    window.events.closed += _cleanup

    _start_tray(window)  # 托盘：最小化到任务栏 / 唤回 / 菜单退出全退

    webview.start(  # 阻塞式 GUI 消息循环
        localization=LOCALIZATION,
        icon=str(icon) if icon.is_file() else None,
    )
    _cleanup()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
