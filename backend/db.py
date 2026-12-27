"""SQLCipher3 加密数据库连接（AES-256 全库加密）。

SPEC 6.2：连接后立即执行 ``PRAGMA key`` 与 ``PRAGMA cipher_compatibility = 4``。
"""
from __future__ import annotations

from pathlib import Path

import sqlcipher3

from . import config


def _quote(value: str) -> str:
    """PRAGMA 语句不支持参数绑定，手动转义单引号。"""
    return "'" + value.replace("'", "''") + "'"


def connect(db_path: Path | str | None = None, passphrase: str | None = None) -> sqlcipher3.Connection:
    """打开加密连接，``db_path`` 缺省为 ``data/vin-seal.db``。"""
    path = Path(db_path) if db_path is not None else config.DB_PATH
    path.parent.mkdir(parents=True, exist_ok=True)

    key = passphrase if passphrase else config.load_passphrase()
    conn = sqlcipher3.connect(str(path))
    conn.row_factory = sqlcipher3.Row
    conn.execute("PRAGMA key = " + _quote(key))
    conn.execute("PRAGMA cipher_compatibility = 4")
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def rekey(conn: sqlcipher3.Connection, new_passphrase: str) -> None:
    """原地换密（SQLCipher ``PRAGMA rekey``，全库重加密）；落盘 config.json 由调用方负责。"""
    conn.execute("PRAGMA rekey = " + _quote(new_passphrase))
