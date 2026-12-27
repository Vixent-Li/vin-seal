"""三级假删除文件状态机（核心骨干逻辑，任何功能禁止绕过）。

铁律（AGENTS.md 元指令 4.3）：全项目任何删除路径严禁 ``os.remove`` / ``shutil.rmtree``。
物理文件只允许在 ``data/`` 三级仓库之间用 ``os.replace`` 原子移动：

    active  ->  data/vault/{contract_id}/{column_key}/
    deleted ->  data/recycle_bin/
    purged  ->  data/.archive_purged/          （隐藏归档，人工 Shift+Delete 才真清理）

允许的状态流转：

    active  --删除-->  deleted  --还原-->  active
    deleted --清空回收站-->  purged（终态）

原子性约定：状态变更 = 物理移动 + 数据库更新。先移动文件再提交数据库；
若数据库提交失败，将文件移回原位、回滚事务后抛出异常。
"""
from __future__ import annotations

import hashlib
import os
import shutil
import uuid
from dataclasses import dataclass
from pathlib import Path

from .. import config


class LifecycleError(RuntimeError):
    """文件生命周期操作失败（含数据库与文件系统不一致）。"""


class InvalidTransition(LifecycleError):
    """非法状态流转，例如对已删除文件再次执行删除。"""


@dataclass(frozen=True)
class Storage:
    """三级仓库根目录定义，``root`` 即 SPEC 中的 ``data/``。"""

    root: Path

    @classmethod
    def from_config(cls) -> "Storage":
        return cls(root=config.DATA_DIR)

    @property
    def vault(self) -> Path:
        return self.root / "vault"

    @property
    def recycle_bin(self) -> Path:
        return self.root / "recycle_bin"

    @property
    def archive(self) -> Path:
        return self.root / ".archive_purged"

    def vault_dir(self, contract_id: int, column_key: str) -> Path:
        return self.vault / str(contract_id) / column_key

    def relpath(self, path: Path) -> str:
        return path.relative_to(self.root).as_posix()

    def abspath(self, rel_path: str) -> Path:
        return self.root / Path(rel_path)


def _storage(storage: Storage | None) -> Storage:
    return storage if storage is not None else Storage.from_config()


def ensure_storage(storage: Storage | None = None) -> None:
    """初始化三级仓库目录（幂等）。"""
    s = _storage(storage)
    for directory in (s.vault, s.recycle_bin, s.archive):
        directory.mkdir(parents=True, exist_ok=True)


def make_stored_name(original_filename: str) -> str:
    """物理文件名 = uuid + 原扩展名，杜绝跨合同/跨列重名冲突。"""
    ext = Path(original_filename).suffix.lower()[:16]
    return f"{uuid.uuid4().hex}{ext}"


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _atomic_move(src: Path, dst: Path) -> Path:
    """同卷原子移动。本函数是全项目唯一允许的"物理搬移"入口，绝不删除文件。"""
    if not src.exists():
        raise LifecycleError(f"源文件不存在，数据库与文件系统不一致：{src}")
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists():
        # uuid 理论不碰撞；兜底策略为改名保留（绝不覆盖、绝不删除）
        dst = dst.with_name(f"{dst.stem}_{uuid.uuid4().hex[:8]}{dst.suffix}")
    os.replace(src, dst)
    return dst


def _row(conn, attachment_id: int):
    row = conn.execute(
        "SELECT id, contract_id, column_key, stored_name, rel_path, status "
        "FROM attachments WHERE id = ?",
        (attachment_id,),
    ).fetchone()
    if row is None:
        raise LifecycleError(f"附件记录不存在：{attachment_id}")
    return row


def ingest_upload(
    conn,
    contract_id: int,
    column_key: str,
    src_path: Path | str,
    original_filename: str | None = None,
    storage: Storage | None = None,
) -> int:
    """将源文件纳入 active 仓库并登记附件记录（复制语义，源文件保持不动）。"""
    s = _storage(storage)
    ensure_storage(s)

    src = Path(src_path)
    if not src.is_file():
        raise LifecycleError(f"待入库文件不存在：{src}")
    if conn.execute("SELECT 1 FROM contracts WHERE id = ?", (contract_id,)).fetchone() is None:
        raise LifecycleError(f"合同不存在：{contract_id}")
    if conn.execute("SELECT 1 FROM doc_columns WHERE column_key = ?", (column_key,)).fetchone() is None:
        raise LifecycleError(f"单据类型不存在：{column_key}")

    original = original_filename or src.name
    stored_name = make_stored_name(original)
    dest = s.vault_dir(contract_id, column_key) / stored_name
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dest)

    try:
        cur = conn.execute(
            "INSERT INTO attachments "
            "(contract_id, column_key, original_filename, stored_name, rel_path, file_hash, file_size, status) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, 'active')",
            (
                contract_id,
                column_key,
                original,
                stored_name,
                s.relpath(dest),
                sha256_of(dest),
                dest.stat().st_size,
            ),
        )
        conn.commit()
    except Exception:
        conn.rollback()
        # 禁止删除（元指令 4.3）：入库失败的副本只能降级移入回收站，由人工处置
        _atomic_move(dest, s.recycle_bin / stored_name)
        raise
    return int(cur.lastrowid)


def ingest_stream(
    conn,
    contract_id: int,
    column_key: str,
    stream,
    original_filename: str,
    storage: Storage | None = None,
) -> int:
    """将上传流直接写入 active 仓库并登记（上传接口专用，全程无临时文件）。"""
    s = _storage(storage)
    ensure_storage(s)

    if conn.execute("SELECT 1 FROM contracts WHERE id = ?", (contract_id,)).fetchone() is None:
        raise LifecycleError(f"合同不存在：{contract_id}")
    if conn.execute("SELECT 1 FROM doc_columns WHERE column_key = ?", (column_key,)).fetchone() is None:
        raise LifecycleError(f"单据类型不存在：{column_key}")

    original = original_filename or "paste.png"
    stored_name = make_stored_name(original)
    dest = s.vault_dir(contract_id, column_key) / stored_name
    dest.parent.mkdir(parents=True, exist_ok=True)
    with dest.open("wb") as fh:
        shutil.copyfileobj(stream, fh)

    try:
        cur = conn.execute(
            "INSERT INTO attachments "
            "(contract_id, column_key, original_filename, stored_name, rel_path, file_hash, file_size, status) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, 'active')",
            (
                contract_id,
                column_key,
                original,
                stored_name,
                s.relpath(dest),
                sha256_of(dest),
                dest.stat().st_size,
            ),
        )
        conn.commit()
    except Exception:
        conn.rollback()
        # 禁止删除（元指令 4.3）：入库失败的副本只能降级移入回收站，由人工处置
        _atomic_move(dest, s.recycle_bin / stored_name)
        raise
    return int(cur.lastrowid)


def missing_files(conn, attachment_ids, storage: Storage | None = None) -> list[int]:
    """预检：返回物理文件已缺失的附件 id（级联操作前校验，避免半完成态）。"""
    s = _storage(storage)
    missing: list[int] = []
    for attachment_id in attachment_ids:
        row = _row(conn, attachment_id)
        if row is not None and not s.abspath(row["rel_path"]).exists():
            missing.append(int(attachment_id))
    return missing


def mark_deleted(conn, attachment_id: int, storage: Storage | None = None) -> None:
    """active -> deleted：物理移入回收站（前端文案显示"删除"）。"""
    s = _storage(storage)
    row = _row(conn, attachment_id)
    if row["status"] != "active":
        raise InvalidTransition(f"仅 active 可删除，当前状态：{row['status']}")

    src = s.abspath(row["rel_path"])
    moved = _atomic_move(src, s.recycle_bin / row["stored_name"])
    try:
        conn.execute(
            "UPDATE attachments SET status = 'deleted', rel_path = ?, "
            "updated_at = datetime('now', 'localtime') WHERE id = ?",
            (s.relpath(moved), attachment_id),
        )
        conn.commit()
    except Exception:
        conn.rollback()
        _atomic_move(moved, src)
        raise


def restore(conn, attachment_id: int, storage: Storage | None = None) -> None:
    """deleted -> active：从回收站还原回 vault 原槽位。"""
    s = _storage(storage)
    row = _row(conn, attachment_id)
    if row["status"] != "deleted":
        raise InvalidTransition(f"仅 deleted 可还原，当前状态：{row['status']}")

    src = s.abspath(row["rel_path"])
    moved = _atomic_move(src, s.vault_dir(row["contract_id"], row["column_key"]) / row["stored_name"])
    try:
        conn.execute(
            "UPDATE attachments SET status = 'active', rel_path = ?, "
            "updated_at = datetime('now', 'localtime') WHERE id = ?",
            (s.relpath(moved), attachment_id),
        )
        conn.commit()
    except Exception:
        conn.rollback()
        _atomic_move(moved, src)
        raise


def purge(conn, attachment_id: int, storage: Storage | None = None) -> None:
    """deleted -> purged：移入隐藏归档，界面彻底不可见（终态）。"""
    s = _storage(storage)
    row = _row(conn, attachment_id)
    if row["status"] != "deleted":
        raise InvalidTransition(f"仅 deleted 可清空，当前状态：{row['status']}")

    src = s.abspath(row["rel_path"])
    moved = _atomic_move(src, s.archive / row["stored_name"])
    try:
        conn.execute(
            "UPDATE attachments SET status = 'purged', rel_path = ?, "
            "updated_at = datetime('now', 'localtime') WHERE id = ?",
            (s.relpath(moved), attachment_id),
        )
        conn.commit()
    except Exception:
        conn.rollback()
        _atomic_move(moved, src)
        raise


def empty_recycle_bin(conn, storage: Storage | None = None) -> int:
    """清空回收站：批量 deleted -> purged，返回清空条数。"""
    s = _storage(storage)
    ids = [r["id"] for r in conn.execute("SELECT id FROM attachments WHERE status = 'deleted'").fetchall()]
    for attachment_id in ids:
        purge(conn, attachment_id, s)
    return len(ids)


def has_live_files(conn, column_key: str) -> bool:
    """该单据类型下是否存在有效文件（active 或回收站中待还原的 deleted）。"""
    row = conn.execute(
        "SELECT COUNT(*) AS n FROM attachments WHERE column_key = ? AND status IN ('active', 'deleted')",
        (column_key,),
    ).fetchone()
    return bool(row["n"])


def assert_column_deletable(conn, column_key: str) -> None:
    """ADR-005 修订：列下挂有任何文件（含归档件）即禁止删除表头列，防止孤儿化历史数据。"""
    if has_live_files(conn, column_key):
        raise LifecycleError(f"单据类型「{column_key}」下仍挂载有效文件，禁止删除该表头列")
    row = conn.execute(
        "SELECT COUNT(*) AS n FROM attachments WHERE column_key = ? AND status = 'purged'",
        (column_key,),
    ).fetchone()
    if row["n"]:
        raise LifecycleError(f"单据类型「{column_key}」下存在历史归档文件（{row['n']} 件），禁止删除该表头列")
