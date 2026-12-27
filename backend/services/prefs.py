"""用户偏好持久化：主题 / 强调配色 / 字号 / 表单默认预填（ADR-018）。

存储位置为加密库 ``settings`` 表（key = ``prefs``，JSON 文本）——设置随
``data/`` 备份一并保存，不再依赖 ``data/config.json``（该文件降级为仅存
解密口令 ``passphrase``）。首次读取时自动把 config.json 中的旧 prefs 迁入
数据库，并从 config.json 中摘除该键（passphrase 等其他键绝不触碰）。
"""
from __future__ import annotations

import json

from .. import config, db
from ..schema import DDL_SETTINGS

_PREFS_KEY = "prefs"


def _ensure_table(conn) -> None:
    conn.execute(DDL_SETTINGS)
    conn.commit()


def _read_legacy_prefs() -> dict | None:
    """读取 data/config.json 的旧 prefs 键（迁移期一次性来源）。"""
    if not config.CONFIG_PATH.exists():
        return None
    try:
        data = json.loads(config.CONFIG_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    prefs = data.get("prefs") if isinstance(data, dict) else None
    return prefs if isinstance(prefs, dict) else None


def _strip_legacy_prefs() -> None:
    """迁移完成后从 config.json 摘除 prefs 键（保留 passphrase 等其他键）。"""
    if not config.CONFIG_PATH.exists():
        return
    try:
        data = json.loads(config.CONFIG_PATH.read_text(encoding="utf-8"))
        if not isinstance(data, dict) or "prefs" not in data:
            return
        data.pop("prefs", None)
        config.CONFIG_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    except (OSError, ValueError):
        pass


def _migrate_legacy(conn) -> dict | None:
    """config.json prefs → settings 表（一次性）。返回迁入的 prefs 或 None。"""
    legacy = _read_legacy_prefs()
    if legacy is None:
        return None
    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now', 'localtime'))",
        (_PREFS_KEY, json.dumps(legacy, ensure_ascii=False)),
    )
    conn.commit()
    _strip_legacy_prefs()
    return legacy


def load_prefs() -> dict:
    """读取用户偏好（加密库 settings 表；空库自动从 config.json 迁移）。"""
    conn = db.connect()
    try:
        _ensure_table(conn)
        row = conn.execute("SELECT value FROM settings WHERE key = ?", (_PREFS_KEY,)).fetchone()
        if row is not None:
            try:
                prefs = json.loads(row["value"])
                if isinstance(prefs, dict):
                    return prefs
            except ValueError:
                pass
        migrated = _migrate_legacy(conn)
        return migrated or {}
    finally:
        conn.close()


def save_prefs(prefs: dict) -> dict:
    """整体写回用户偏好（覆盖式，单键 prefs）。"""
    conn = db.connect()
    try:
        _ensure_table(conn)
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now', 'localtime'))",
            (_PREFS_KEY, json.dumps(prefs, ensure_ascii=False)),
        )
        conn.commit()
    finally:
        conn.close()
    _strip_legacy_prefs()
    return prefs
