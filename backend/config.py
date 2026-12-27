"""全局配置：存储路径、加密开关（微章 vin-seal）。

路径锚定方案（Phase 6）：
- 静态资源目录：冻结 = ``sys._MEIPASS``（PyInstaller 解压目录），开发态 = backend/ 所在项目根；
- 用户数据目录：无论静态/动态都锚定在**可执行文件/项目根同级** ``data/``（便携目录可整体拷走）；
- 数据库：SQLite + SQLCipher（AES-256 全库加密），口令可经 ``data/config.json`` 覆盖。

预设默认解密口令：``lxp724093``（SPEC 6.2 注明不得擅自修改），支持在配置层修改，
并提供独立的解密导出工具（services/exporter.py）。
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]

# ===== 路径锚定（Phase 6 数据丢失防线）=====
IS_FROZEN = bool(getattr(sys, "frozen", False))
APP_DIR = Path(sys.executable).resolve().parent if IS_FROZEN else BASE_DIR
RESOURCE_DIR = Path(getattr(sys, "_MEIPASS", str(BASE_DIR))).resolve()

# ===== 数据仓库（SPEC 第 6 节：三级假删除流转的唯一托管地）=====
# 测试可通过环境变量 ``VIN_SEAL_DATA_DIR`` 重定向到临时目录（冒烟不污染真实数据）
DATA_DIR = Path(os.environ.get("VIN_SEAL_DATA_DIR") or (APP_DIR / "data"))
DB_PATH = DATA_DIR / "vin-seal.db"
VAULT_DIR = DATA_DIR / "vault"                # active
RECYCLE_BIN_DIR = DATA_DIR / "recycle_bin"    # deleted
ARCHIVE_DIR = DATA_DIR / ".archive_purged"    # purged（隐藏归档，供人工彻底删除）
CONFIG_PATH = DATA_DIR / "config.json"

# ===== 静态资源（冻结态 _MEIPASS，开发态项目根）=====
# 前端为 Next.js 静态导出（P2 迁移后构建产物落在 frontend/out）
FRONTEND_DIST = RESOURCE_DIR / "frontend" / "out"
ASSETS_DIR = RESOURCE_DIR / "backend" / "assets"
APP_VERSION = "Beta 0.1.1"
APP_SEMVER = "0.1.1"  # 数字版本（与 vin.manifest.json / 发布 tag 对齐，供自动更新比对）


def resource_path(*parts: str) -> Path:
    """定位打包内置的静态资源（图标等）。"""
    return RESOURCE_DIR.joinpath(*parts)


DEFAULT_PASSPHRASE = "admin"  # ggignore 出厂默认口令（首次使用强制变更，见 services/passphrase.py）


def load_passphrase() -> str:
    """读取加密口令：优先 ``data/config.json``，否则默认口令。"""
    if CONFIG_PATH.exists():
        try:
            data = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
            value = data.get("passphrase")
            if isinstance(value, str) and value:
                return value
        except (OSError, ValueError):
            pass
    return DEFAULT_PASSPHRASE


def save_passphrase(value: str) -> None:
    """把新口令写入 ``data/config.json``（保留其他键，如历史 prefs）。"""
    data: dict = {}
    if CONFIG_PATH.exists():
        try:
            loaded = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                data = loaded
        except (OSError, ValueError):
            data = {}
    data["passphrase"] = value
    CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
    CONFIG_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def load_prefs() -> dict:
    """兼容入口：用户偏好改存加密库 settings 表（ADR-018），见 services/prefs.py。"""
    from .services import prefs as prefs_store

    return prefs_store.load_prefs()


def save_prefs(prefs: dict) -> dict:
    """兼容入口：用户偏好改存加密库 settings 表（ADR-018），见 services/prefs.py。"""
    from .services import prefs as prefs_store

    return prefs_store.save_prefs(prefs)


def ensure_dirs() -> None:
    """初始化数据目录（数据桶等）。"""
    for directory in (DATA_DIR, VAULT_DIR, RECYCLE_BIN_DIR, ARCHIVE_DIR):
        directory.mkdir(parents=True, exist_ok=True)
