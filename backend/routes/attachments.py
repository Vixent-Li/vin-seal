"""动态票据表头与附件 REST API（SPEC 4.3 / 6.1，FastAPI 移植版）。

- 表头全生命周期管理（ADR-005）：删除时校验无有效文件才放行；
- 附件的上传/状态流转全托管 file_lifecycle 三级状态机；
- 下载：原文件名回传（RFC 5987 ``filename*=UTF-8''``）。
- 2026-12-28 用户裁定：文档预览引擎整体砍除（preview 路由不迁），附件操作只保留
  上传/下载/删除/还原；「另存为」走桌面壳原生保存对话框（main.py js_api）。
"""
from __future__ import annotations

import mimetypes
import re
import uuid
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, File, Form, Request, UploadFile
from fastapi.responses import FileResponse

from ..services import file_lifecycle as fl
from ..services.exporter import WINDOWS_RESERVED
from .common import err, get_conn, json_body, json_out, parse_int, query_str

router = APIRouter()

SAFE_NAME_RE = re.compile(r'[\\/:*?"<>|\r\n]+')


def _normalize_filename(raw) -> str:
    """上传文件名：剔除路径/非法字符，兼容 multipart 解码造成的 UTF-8/Latin-1 错位。"""
    if isinstance(raw, bytes):
        raw = raw.decode("utf-8", "replace")
    name = (raw or "").strip() or "upload.bin"
    if any("\udc00" <= ch <= "\udcff" or 0x80 <= ord(ch) <= 0xFF for ch in name):
        try:
            repaired = name.encode("latin-1").decode("utf-8")
            if repaired.strip():
                name = repaired
        except (UnicodeEncodeError, UnicodeDecodeError):
            pass
    name = SAFE_NAME_RE.sub("_", name).lstrip(". ")
    if Path(name).stem.upper() in WINDOWS_RESERVED:
        name = f"_{name}"
    if len(name) > 180:
        suffix = Path(name).suffix
        name = (name[: 180 - len(suffix)] + suffix) if suffix and len(suffix) <= 16 else name[:180]
    return name or "upload.bin"


@router.get("/api/doc-columns")
def list_doc_columns():
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT dc.*, "
            "(SELECT COUNT(*) FROM attachments a WHERE a.column_key = dc.column_key AND a.status = 'active') AS active_count, "
            "(SELECT COUNT(*) FROM attachments a WHERE a.column_key = dc.column_key AND a.status = 'deleted') AS deleted_count "
            "FROM doc_columns dc ORDER BY dc.sort_order, dc.id"
        ).fetchall()
        return json_out({"items": [dict(r) for r in rows]})
    finally:
        conn.close()


@router.post("/api/doc-columns")
async def create_doc_column(request: Request):
    try:
        payload = await json_body(request)
    except Exception:  # noqa: BLE001
        return err("请求体非法")
    label = str(payload.get("label") or "").strip()
    if not label:
        return err("单据类型名不能为空")
    if len(label) > 20:
        return err("单据类型名过长（最多 20 字）")

    conn = get_conn()
    try:
        if conn.execute("SELECT 1 FROM doc_columns WHERE label = ?", (label,)).fetchone():
            return err(f"单据类型「{label}」已存在")
        column_key = "doc_" + uuid.uuid4().hex[:12]  # 文件系统安全的稳定标识
        max_order = conn.execute("SELECT COALESCE(MAX(sort_order), -1) AS m FROM doc_columns").fetchone()["m"]
        conn.execute(
            "INSERT INTO doc_columns (column_key, label, sort_order, is_default) VALUES (?, ?, ?, 0)",
            (column_key, label, int(max_order) + 1),
        )
        conn.commit()
        return json_out({"column_key": column_key, "label": label}, 201)
    finally:
        conn.close()


@router.delete("/api/doc-columns/{column_key}")
def delete_doc_column(column_key: str):
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM doc_columns WHERE column_key = ?", (column_key,)).fetchone()
        if row is None:
            return err("单据类型不存在", 404)
        if row["is_default"]:
            return err("预设的单据类型（发货单/验收单）不可删除")
        try:
            fl.assert_column_deletable(conn, column_key)  # ADR-005 无有效文件才可删
        except fl.LifecycleError as exc:
            return err(str(exc))
        conn.execute("DELETE FROM doc_columns WHERE column_key = ?", (column_key,))
        conn.commit()
        return json_out({"column_key": column_key, "deleted": True})
    finally:
        conn.close()


# ============ 附件上传 / 状态流转 / 回收站 ============


@router.post("/api/contracts/{contract_id}/attachments")
async def upload_attachments(
    contract_id: str,
    request: Request,
    column_key: str = Form(""),
    files: list[UploadFile] = File(default=[]),
):
    try:
        cid = parse_int(contract_id, "contract_id")
    except ValueError as exc:
        return err(str(exc))
    column_key = (column_key or query_str(request, "column_key")).strip()
    if not column_key:
        return err("缺少 column_key")
    uploads = [f for f in files if f.filename is not None]
    if not uploads:
        return err("未收到任何文件")

    conn = get_conn()
    try:
        contract = conn.execute("SELECT id, status FROM contracts WHERE id = ?", (cid,)).fetchone()
        if contract is None:
            return err("合同不存在", 404)
        if contract["status"] != "active":
            return err(f"仅 active 合同可挂载文件（当前状态：{contract['status']}）")
        if conn.execute("SELECT 1 FROM doc_columns WHERE column_key = ?", (column_key,)).fetchone() is None:
            return err(f"单据类型不存在（{column_key}）")

        ids, names, failed = [], [], []
        for index, upload in enumerate(uploads):
            filename = _normalize_filename(upload.filename)
            try:
                attachment_id = fl.ingest_stream(conn, cid, column_key, upload.file, filename)
            except (fl.LifecycleError, fl.InvalidTransition, OSError, ValueError) as exc:
                failed.append({"index": index, "filename": filename, "error": str(exc)})
                continue
            ids.append(attachment_id)
            names.append(filename)
        if not ids and failed:
            return err(f"全部 {len(failed)} 个文件入库失败：{failed[0]['error']}")
        return json_out({"ids": ids, "original_filenames": names, "count": len(ids), "failed": failed}, 201)
    finally:
        conn.close()


@router.get("/api/attachments")
def list_attachments(request: Request):
    conn = get_conn()
    try:
        status = query_str(request, "status", "active") or "active"
        if status not in ("active", "deleted", "purged"):
            return err("「status」取值非法")
        where = ["a.status = ?"]
        params: list = [status]
        raw_contract_id = query_str(request, "contract_id")
        if raw_contract_id:
            try:
                where.append("a.contract_id = ?")
                params.append(parse_int(raw_contract_id, "contract_id"))
            except ValueError as exc:
                return err(str(exc))
        raw_column_key = query_str(request, "column_key")
        if raw_column_key:
            where.append("a.column_key = ?")
            params.append(raw_column_key)
        rows = conn.execute(
            "SELECT a.*, c.our_contract_no, c.contract_name, dc.label AS column_label "
            "FROM attachments a "
            "JOIN contracts c ON c.id = a.contract_id "
            "LEFT JOIN doc_columns dc ON dc.column_key = a.column_key "
            f"WHERE {' AND '.join(where)} ORDER BY a.created_at DESC, a.id DESC",
            params,
        ).fetchall()
        return json_out({"items": [dict(r) for r in rows], "total": len(rows)})
    finally:
        conn.close()


@router.delete("/api/attachments/{attachment_id}")
def delete_attachment(attachment_id: str):
    """删除当前版本附件（active -> deleted，移入回收站可还原）。"""
    return _transition(attachment_id, fl.mark_deleted, ("active",), "deleted")


@router.post("/api/attachments/{attachment_id}/restore")
def restore_attachment(attachment_id: str):
    """还原（deleted -> active，vault 原位置）；父合同须仍在用（active），防止还原进回收站合同。"""
    try:
        aid = parse_int(attachment_id, "attachment_id")
    except ValueError as exc:
        return err(str(exc))
    conn = get_conn()
    try:
        row = conn.execute(
            "SELECT c.status AS contract_status FROM attachments a "
            "JOIN contracts c ON c.id = a.contract_id WHERE a.id = ?",
            (aid,),
        ).fetchone()
        if row is not None and row["contract_status"] != "active":
            return err(f"父合同已入回收站（{row['contract_status']}），请先还原合同再还原附件", 409)
    finally:
        conn.close()
    return _transition(attachment_id, fl.restore, ("deleted",), "active")


@router.get("/api/recycle-bin")
def view_recycle_bin():
    """回收站视图（deleted 状态的附件 + 合同计数），提供批量还原入口。"""
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT a.*, c.our_contract_no, c.contract_name, dc.label AS column_label "
            "FROM attachments a "
            "JOIN contracts c ON c.id = a.contract_id "
            "LEFT JOIN doc_columns dc ON dc.column_key = a.column_key "
            "WHERE a.status = 'deleted' ORDER BY a.updated_at DESC, a.id DESC"
        ).fetchall()
        contract_total = conn.execute(
            "SELECT COUNT(*) AS n FROM contracts WHERE status = 'deleted'"
        ).fetchone()["n"]
        return json_out(
            {"items": [dict(r) for r in rows], "total": len(rows), "contract_total": contract_total}
        )
    finally:
        conn.close()


@router.post("/api/recycle-bin/empty")
def empty_recycle_bin():
    """清空回收站（deleted -> purged，物理移入隐藏归档，绝不直接删除）。

    合同与文件一并清出：deleted 合同同置 purged（与前端承诺一致），
    此后合同不可再还原；物理文件缺失时整体取消（防半完成态）。
    """
    conn = get_conn()
    try:
        ids = [
            r["id"]
            for r in conn.execute("SELECT id FROM attachments WHERE status = 'deleted'").fetchall()
        ]
        missing = fl.missing_files(conn, ids)
        if missing:
            return err(f"{len(missing)} 个附件的物理文件缺失（数据库与文件系统不一致），操作已取消", 409)
        try:
            purged = fl.empty_recycle_bin(conn)
        except fl.LifecycleError as exc:
            return err(str(exc), 409)
        contracts_purged = conn.execute(
            "UPDATE contracts SET status = 'purged', updated_at = datetime('now', 'localtime') "
            "WHERE status = 'deleted'"
        ).rowcount
        conn.commit()
        return json_out({"purged": purged, "contracts_purged": contracts_purged})
    finally:
        conn.close()


@router.get("/api/attachments/{attachment_id}/download")
def download_attachment(attachment_id: str):
    try:
        aid = parse_int(attachment_id, "attachment_id")
    except ValueError as exc:
        return err(str(exc))
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM attachments WHERE id = ?", (aid,)).fetchone()
        if row is None:
            return err("附件不存在", 404)
        if row["status"] == "purged":
            return err("该文件已进归档站，无法下载", 410)

        path = fl.Storage.from_config().abspath(row["rel_path"])
        if not Path(path).is_file():
            return err("物理文件缺失（数据库与文件系统不一致）", 404)

        original = row["original_filename"]
        mime = mimetypes.guess_type(original)[0] or "application/octet-stream"
        ascii_name = re.sub(r"[^\x20-\x7E]", "_", original).replace('"', "_") or "download"
        disposition = (
            f'attachment; filename="{ascii_name}"; filename*=UTF-8\'\'{quote(original, safe="")}'
        )
        return FileResponse(
            path=str(path),
            media_type=mime,
            filename=ascii_name,
            content_disposition_type="attachment",
            headers={"Content-Disposition": disposition},
        )
    finally:
        conn.close()


def _transition(attachment_id: str, action, allowed_states, new_state: str):
    try:
        aid = parse_int(attachment_id, "attachment_id")
    except ValueError as exc:
        return err(str(exc))
    conn = get_conn()
    try:
        row = conn.execute("SELECT status FROM attachments WHERE id = ?", (aid,)).fetchone()
        if row is None:
            return err("附件不存在", 404)
        if row["status"] not in allowed_states:
            return err(f"当前状态（{row['status']}）不允许该操作", 409)
        try:
            action(conn, aid)
        except (fl.LifecycleError, fl.InvalidTransition) as exc:
            return err(str(exc), 409)
        return json_out({"id": aid, "status": new_state})
    finally:
        conn.close()
