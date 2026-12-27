"""明文导出器（SPEC 6.2）：加密库无损导出 + 附件按「合同编号_合同名称」归档。

- 数据库：``ATTACH ... KEY ''`` + ``SELECT sqlcipher_export('plaintext')`` 导出标准明文
  SQLite（与 scripts/verify_sqlcipher.py 第 5 步同一已验证路径），导出后用标准库
  ``sqlite3`` 做完整性与行数复核。
- 附件：按 ``{合同编号}_{合同名称}/{单据类型}/{原始文件名}`` 结构复制导出为普通文件夹
  （复制语义，源文件绝不动、绝删除；同名自动加 ``_2`` 后缀，绝不覆盖）。

关于页【导出明文数据库与附件包】与独立解密小工具共用本模块。
"""
from __future__ import annotations

import datetime as _dt
import re
import shutil
import sqlite3
from pathlib import Path

from .. import config, db
from . import file_lifecycle as fl

SAFE_NAME_RE = re.compile(r'[\\/:*?"<>|\r\n\x00-\x1f]+')
WINDOWS_RESERVED = {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))}


def sanitize_dirname(name: str, fallback: str = "未命名") -> str:
    """文件系统安全目录名/文件名（Windows 兼容：保留名防护 + 截断保扩展名）。"""
    cleaned = SAFE_NAME_RE.sub("_", (name or "").strip()).strip(". ")
    if Path(cleaned).stem.upper() in WINDOWS_RESERVED:
        cleaned = f"_{cleaned}"
    if len(cleaned) > 120:
        suffix = Path(cleaned).suffix
        if suffix and len(suffix) <= 16:
            cleaned = cleaned[: 120 - len(suffix)] + suffix
        else:
            cleaned = cleaned[:120]
    return cleaned or fallback


def _unique_dest(dest: Path) -> Path:
    """目标已存在时追加 ``_2``、``_3``……（绝不覆盖、绝不删除）。"""
    if not dest.exists():
        return dest
    stem, suffix = dest.stem, dest.suffix
    for n in range(2, 1000):
        candidate = dest.with_name(f"{stem}_{n}{suffix}")
        if not candidate.exists():
            return candidate
    raise RuntimeError(f"目标文件名冲突过多，无法避让：{dest}")


def export_plaintext_db(src_db: Path, dest_db: Path, passphrase: str | None = None) -> dict:
    """sqlcipher_export 导出明文 SQLite，并用标准库 sqlite3 复核。"""
    if not src_db.is_file():
        raise RuntimeError(f"加密数据库不存在：{src_db}")
    dest_db.parent.mkdir(parents=True, exist_ok=True)
    dest_db = _unique_dest(dest_db)

    conn = db.connect(src_db, passphrase)
    try:
        try:
            conn.execute("ATTACH DATABASE ? AS plaintext KEY ''", (str(dest_db),))
            conn.execute("SELECT sqlcipher_export('plaintext')")
            conn.execute("DETACH DATABASE plaintext")
        except Exception:
            conn.close()
            dest_db.unlink(missing_ok=True)  # 失败不留明文残留
            raise
    finally:
        conn.close()

    # 复核：标准 sqlite3 必须能打开且完整
    try:
        probe = sqlite3.connect(str(dest_db))
        try:
            integrity = probe.execute("PRAGMA integrity_check").fetchone()[0]
            counts = {
                table: probe.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
                for table in ("contracts", "contract_items", "doc_columns", "attachments")
            }
        finally:
            probe.close()
    except Exception:
        dest_db.unlink(missing_ok=True)  # 复核失败不留明文残留
        raise
    return {"db_path": str(dest_db), "integrity": integrity, "counts": counts}


def export_attachments(dest_dir: Path, data_dir: Path | None = None, conn=None) -> dict:
    """附件按「合同编号_合同名称/单据类型/原文件名」复制归档（复制语义）。"""
    root = Path(data_dir) if data_dir is not None else config.DATA_DIR
    storage = fl.Storage(root=root)

    own_conn = conn is None
    if own_conn:
        conn = db.connect(root / config.DB_PATH.name)
    try:
        rows = conn.execute(
            "SELECT a.original_filename, a.rel_path, a.status, c.our_contract_no, c.contract_name, "
            "dc.label AS column_label "
            "FROM attachments a "
            "JOIN contracts c ON c.id = a.contract_id "
            "LEFT JOIN doc_columns dc ON dc.column_key = a.column_key "
            "ORDER BY c.id, a.id"
        ).fetchall()
    finally:
        if own_conn:
            conn.close()

    copied, missing = 0, 0
    seen: dict[Path, int] = {}
    for row in rows:
        src = storage.abspath(row["rel_path"])
        if not src.is_file():
            missing += 1
            continue
        contract_dir = sanitize_dirname(f"{row['our_contract_no']}_{row['contract_name']}")
        column_dir = sanitize_dirname(row["column_label"] or "未分类单据")
        original = sanitize_dirname(row["original_filename"], fallback=src.name)
        target_dir = dest_dir / "attachments" / contract_dir / column_dir
        target_dir.mkdir(parents=True, exist_ok=True)
        target = _unique_dest(target_dir / original)
        shutil.copy2(src, target)  # 复制导出，源文件绝不动、绝删除
        seen[target] = 1
        copied += 1
    return {"files_copied": copied, "files_missing": missing, "contracts": len({r["our_contract_no"] for r in rows})}


def export_package(
    dest_dir: Path | str,
    passphrase: str | None = None,
    data_dir: Path | str | None = None,
) -> dict:
    """一键导出：明文库 ``vin-seal_decrypted_YYYYMMDD.db`` + 附件归档包。"""
    dest = Path(dest_dir)
    dest.mkdir(parents=True, exist_ok=True)
    root = Path(data_dir) if data_dir is not None else config.DATA_DIR
    src_db = root / config.DB_PATH.name

    stamp = _dt.date.today().strftime("%Y%m%d")
    db_result = None
    try:
        db_result = export_plaintext_db(src_db, dest / f"vin-seal_decrypted_{stamp}.db", passphrase)
        att_result = export_attachments(dest, root)
    except Exception:
        if db_result:
            Path(db_result["db_path"]).unlink(missing_ok=True)  # 后续失败时明文库一并清理
        raise

    ok = db_result["integrity"] == "ok"
    return {
        "ok": ok,
        "dest_dir": str(dest),
        "db_path": db_result["db_path"],
        "integrity": db_result["integrity"],
        "counts": db_result["counts"],
        "attachments": att_result,
    }
