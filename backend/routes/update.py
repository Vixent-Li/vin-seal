"""自动更新 REST API（GitHub Releases 通道 A，docs/update-design.md）。

能力：检查更新（releases/latest 语义化比对）/ 后台下载 + SHA256 校验（状态轮询）/
应用更新（PowerShell 自更新脚本落盘拉起，调用方随后退出主程序）。
版本源与产物命名契约见 services/updater.py；数据目录 data/ 永不被更新触碰。
"""
from __future__ import annotations

from fastapi import APIRouter

from ..services import updater
from .common import err, json_out

router = APIRouter()


@router.get("/api/update/check")
def update_check():
    try:
        return json_out(updater.check_update())
    except updater.UpdateError as exc:
        return err(str(exc), 502)


@router.post("/api/update/download")
def update_download():
    return json_out(updater.start_download())


@router.get("/api/update/state")
def update_state():
    return json_out(updater.get_state())


@router.post("/api/update/apply")
def update_apply():
    try:
        return json_out(updater.apply_update())
    except updater.UpdateError as exc:
        return err(str(exc), 400)
