"""系统信息与维护 REST API（SPEC 6.1.4 / 7，FastAPI 移植版）。

能力（与原型一致）：系统信息 / 用户偏好（加密库 settings 表）/ 环境自检 /
打开底层归档目录 / 明文导出（数据库 + 附件归档包）。
2026-12-28 裁定：预览引擎砍除，原 office 探测字段一并移除。
"""
from __future__ import annotations

import datetime as _dt
import subprocess
from pathlib import Path

from fastapi import APIRouter, Request
from starlette.concurrency import run_in_threadpool

from .. import config
from ..env_check import format_report, run_checks
from ..services import exporter
from ..services import passphrase as passphrase_svc
from ..services import prefs as prefs_store
from .common import err, json_body, json_out

router = APIRouter()


def _default_export_dir() -> Path:
    stamp = _dt.date.today().strftime("%Y%m%d")
    return config.APP_DIR / "exports" / f"vin-seal_export_{stamp}"


@router.get("/api/system/info")
def system_info():
    return json_out(
        {
            "app": "VIN-Seal",
            "version": config.APP_VERSION,
            "frozen": config.IS_FROZEN,
            "data_dir": str(config.DATA_DIR),
            "db_path": str(config.DB_PATH),
            "archive_dir": str(config.ARCHIVE_DIR),
            "recycle_bin_dir": str(config.RECYCLE_BIN_DIR),
            "default_export_dir": str(_default_export_dir()),
            "encrypted": True,
            "cipher": "SQLCipher AES-256",
            "passphrase_is_default": passphrase_svc.is_default(),
        }
    )


@router.get("/api/system/preferences")
def get_preferences():
    """用户偏好（主题/配色/字号/关闭默认预设），存加密库 settings 表（ADR-018）。"""
    return json_out({"prefs": prefs_store.load_prefs()})


@router.put("/api/system/preferences")
async def put_preferences(request: Request):
    try:
        raw = await json_body(request)
    except Exception:  # noqa: BLE001
        return err("请求体非法")
    if not isinstance(raw, dict):
        return err("请求体应为 JSON 对象")
    return json_out({"prefs": prefs_store.save_prefs(raw)})


@router.post("/api/system/passphrase")
async def change_passphrase(request: Request):
    """变更解密口令（首次使用不校验原口令；其余场景需原口令，见 services/passphrase.py）。"""
    try:
        raw = await json_body(request)
    except Exception:  # noqa: BLE001
        return err("请求体非法")
    if not isinstance(raw, dict):
        return err("请求体应为 JSON 对象")
    try:
        result = passphrase_svc.change_passphrase(
            str(raw.get("old_password") or ""), str(raw.get("new_password") or "")
        )
    except passphrase_svc.PassphraseError as exc:
        return err(str(exc), 400)
    return json_out(result)


@router.get("/api/system/env")
def system_env():
    """运行环境自检（启动自检同源）。"""
    report = run_checks(auto_install=False)
    report["text"] = format_report(report)
    return json_out(report)


@router.post("/api/system/open-archive")
def open_archive():
    """打开底层物理存档目录（调用 explorer.exe，SPEC 6.1.4）。"""
    target = config.ARCHIVE_DIR
    target.mkdir(parents=True, exist_ok=True)
    try:
        subprocess.Popen(["explorer.exe", str(target)])
    except OSError as exc:
        return err(f"无法打开存档目录：{exc}", 500)
    return json_out({"ok": True, "path": str(target)})


@router.post("/api/system/export")
async def export_plaintext(request: Request):
    """导出明文数据库 + 附件归档包（dest_dir 可选）。"""
    try:
        raw = await json_body(request)
    except Exception:  # noqa: BLE001
        return err("请求体非法")
    payload = raw if isinstance(raw, dict) else {}

    raw_dest = str(payload.get("dest_dir") or "").strip()
    dest = Path(raw_dest) if raw_dest else _default_export_dir()
    try:
        result = await run_in_threadpool(exporter.export_package, dest)  # 重活进线程池，不卡事件循环
    except Exception as exc:  # noqa: BLE001 - 导出失败原因原样前置给用户
        return err(f"导出失败：{exc}", 500)
    return json_out(result)
