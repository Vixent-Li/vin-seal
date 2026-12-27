"""合同管理 REST API（SPEC 4.1，FastAPI 移植版）。

校验规则（与原型一致）：
- ``unpaid_amount`` 缺省自动计算 ``total_amount - paid_amount``，允许前端微调；
- ``is_invoiced = 1`` 时发票号可选填，多值/多分隔符归一为 JSON 数组字符串；不更新即继承；
- 软删除：合同删除时 active 附件一并经 file_lifecycle 转入回收站；还原时一并还原。
"""
from __future__ import annotations

import json
import re
from datetime import date

from fastapi import APIRouter, Request

from ..services import file_lifecycle as fl
from .common import err, escape_like, get_conn, json_body, json_out, money, parse_int, query_str

router = APIRouter()

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
SEARCH_FIELDS = ("our_contract_no", "party_contract_no", "contract_name", "counterparty_name", "our_owner", "party_owner")
REQUIRED_FIELDS = ("our_contract_no", "contract_name", "counterparty_name", "sign_date", "our_owner")
TEXT_FIELDS = ("party_contract_no", "party_owner", "remarks")


def _normalize_invoice_numbers(raw) -> str:
    """发票号归一为 JSON 数组字符串；任何输入都不抛错，非法值清空。"""
    if raw is None:
        return "[]"
    if isinstance(raw, list):
        parts = [str(v).strip() for v in raw]
    else:
        parts = [p.strip() for p in re.split(r"[,，;；\r\n]+", str(raw))]
    return json.dumps([p for p in parts if p], ensure_ascii=False)


def _field_values(payload: dict, current=None) -> dict:
    """统一校验合同字段；``current`` 为编辑时的原始行（缺省继承）。"""

    def pick(key, default=None):
        if key in payload and payload[key] is not None:
            return payload[key]
        return current[key] if current is not None else default

    values = {}
    for key in REQUIRED_FIELDS:
        val = str(pick(key, "") or "").strip()
        if not val:
            raise ValueError(f"「{key}」不能为空")
        values[key] = val
    if not DATE_RE.match(values["sign_date"]):
        raise ValueError("「sign_date」应为 YYYY-MM-DD 格式")
    try:
        date.fromisoformat(values["sign_date"])
    except ValueError:
        raise ValueError("「sign_date」不是有效日期")

    for key in TEXT_FIELDS:
        val = pick(key, "")
        values[key] = str(val).strip() if val is not None else ""

    values["total_amount"] = money(pick("total_amount", 0.0), "合同金额")
    values["paid_amount"] = money(pick("paid_amount", 0.0), "已付金额")

    # 欠款：携带该键即按微调值落库；编辑时不携带则继承原值（不静默覆盖手工微调）；
    # 新建缺省自动计算 total_amount - paid_amount
    if "unpaid_amount" in payload and payload["unpaid_amount"] not in (None, ""):
        values["unpaid_amount"] = money(payload["unpaid_amount"], "欠款金额")
    elif current is not None:
        values["unpaid_amount"] = money(current["unpaid_amount"], "欠款金额")
    else:
        values["unpaid_amount"] = round(values["total_amount"] - values["paid_amount"], 2)

    is_invoiced = pick("is_invoiced", 0)
    try:
        values["is_invoiced"] = 1 if int(is_invoiced) else 0
    except (TypeError, ValueError):
        raise ValueError("「is_invoiced」应为 0 或 1")

    # 发票号：仅当携带该键或新建时才处理（不携带则继承原值，任何更新不破坏）
    if "invoice_numbers" in payload or current is None:
        values["invoice_numbers"] = _normalize_invoice_numbers(pick("invoice_numbers", None))
    else:
        values["invoice_numbers"] = current["invoice_numbers"]

    return values


@router.get("/api/contracts")
def list_contracts(request: Request):
    conn = get_conn()
    try:
        status = query_str(request, "status", "active") or "active"
        query = query_str(request, "q")
        if status not in ("active", "deleted", "purged"):
            return err("「status」取值非法")
        try:
            page = max(parse_int(query_str(request, "page", "1") or 1, "page"), 1)
            raw_size = query_str(request, "page_size", "20") or "20"
            page_size = -1 if raw_size == "all" else max(parse_int(raw_size, "page_size"), 1)
        except ValueError as exc:
            return err(str(exc))

        where = ["status = ?"]
        params: list = [status]
        if query:
            where.append("(" + " OR ".join(f"{f} LIKE ? ESCAPE '\\'" for f in SEARCH_FIELDS) + ")")
            params.extend([f"%{escape_like(query)}%"] * len(SEARCH_FIELDS))
        where_sql = " AND ".join(where)

        total = conn.execute(f"SELECT COUNT(*) AS n FROM contracts WHERE {where_sql}", params).fetchone()["n"]
        limit_sql = "" if page_size == -1 else " LIMIT ? OFFSET ?"
        limit_params = [] if page_size == -1 else [page_size, (page - 1) * page_size]
        rows = conn.execute(
            f"SELECT * FROM contracts WHERE {where_sql} ORDER BY sign_date DESC, id DESC{limit_sql}",
            params + limit_params,
        ).fetchall()
        return json_out(
            {
                "items": [dict(r) for r in rows],
                "total": total,
                "page": page,
                "page_size": page_size,
            }
        )
    finally:
        conn.close()


@router.get("/api/contracts/owners")
def list_owners():
    """历史录入人字典（我方负责人 / 对方负责人 / 对方单位自动补全数据源）。"""
    conn = get_conn()
    try:
        our = [
            r["our_owner"]
            for r in conn.execute(
                "SELECT DISTINCT our_owner FROM contracts WHERE our_owner <> '' ORDER BY our_owner"
            ).fetchall()
        ]
        party = [
            r["party_owner"]
            for r in conn.execute(
                "SELECT DISTINCT party_owner FROM contracts WHERE party_owner IS NOT NULL AND party_owner <> '' "
                "ORDER BY party_owner"
            ).fetchall()
        ]
        counterparties = [
            r["counterparty_name"]
            for r in conn.execute(
                "SELECT DISTINCT counterparty_name FROM contracts WHERE counterparty_name <> '' "
                "ORDER BY counterparty_name"
            ).fetchall()
        ]
        return json_out({"our_owners": our, "party_owners": party, "counterparty_names": counterparties})
    finally:
        conn.close()


@router.get("/api/contracts/{contract_id}")
def get_contract(contract_id: str):
    try:
        cid = parse_int(contract_id, "contract_id")
    except ValueError as exc:
        return err(str(exc))
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM contracts WHERE id = ?", (cid,)).fetchone()
        if row is None:
            return err("合同不存在", 404)
        items = conn.execute(
            "SELECT * FROM contract_items WHERE contract_id = ? ORDER BY sort_order, id", (cid,)
        ).fetchall()
        columns = conn.execute("SELECT * FROM doc_columns ORDER BY sort_order, id").fetchall()
        files = conn.execute(
            "SELECT * FROM attachments WHERE contract_id = ? AND status = 'active' ORDER BY created_at, id",
            (cid,),
        ).fetchall()

        grouped = {c["column_key"]: [] for c in columns}
        for f in files:
            grouped.setdefault(f["column_key"], []).append(dict(f))
        doc_groups = [
            {
                "column_key": c["column_key"],
                "label": c["label"],
                "is_default": c["is_default"],
                "files": grouped.get(c["column_key"], []),
            }
            for c in columns
        ]
        return json_out({"contract": dict(row), "items": [dict(i) for i in items], "doc_groups": doc_groups})
    finally:
        conn.close()


@router.post("/api/contracts")
async def create_contract(request: Request):
    try:
        payload = await json_body(request)
        values = _field_values(payload)
    except (ValueError, json.JSONDecodeError) as exc:
        return err(str(exc) or "请求体非法")
    conn = get_conn()
    try:
        cur = conn.execute(
            "INSERT INTO contracts (our_contract_no, party_contract_no, contract_name, counterparty_name, "
            "sign_date, total_amount, paid_amount, unpaid_amount, is_invoiced, invoice_numbers, "
            "our_owner, party_owner, remarks) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                values["our_contract_no"],
                values["party_contract_no"],
                values["contract_name"],
                values["counterparty_name"],
                values["sign_date"],
                values["total_amount"],
                values["paid_amount"],
                values["unpaid_amount"],
                values["is_invoiced"],
                values["invoice_numbers"],
                values["our_owner"],
                values["party_owner"],
                values["remarks"],
            ),
        )
        conn.commit()
        return json_out({"id": cur.lastrowid}, 201)
    finally:
        conn.close()


@router.put("/api/contracts/{contract_id}")
async def update_contract(contract_id: str, request: Request):
    try:
        cid = parse_int(contract_id, "contract_id")
        payload = await json_body(request)
    except (ValueError, json.JSONDecodeError) as exc:
        return err(str(exc) or "请求体非法")
    conn = get_conn()
    try:
        current = conn.execute("SELECT * FROM contracts WHERE id = ?", (cid,)).fetchone()
        if current is None:
            return err("合同不存在", 404)
        if current["status"] != "active":
            return err(f"仅 active 合同可编辑（当前状态：{current['status']}）")
        try:
            values = _field_values(payload, current)
        except ValueError as exc:
            return err(str(exc))
        conn.execute(
            "UPDATE contracts SET our_contract_no = ?, party_contract_no = ?, contract_name = ?, "
            "counterparty_name = ?, sign_date = ?, total_amount = ?, paid_amount = ?, unpaid_amount = ?, "
            "is_invoiced = ?, invoice_numbers = ?, our_owner = ?, party_owner = ?, remarks = ?, "
            "updated_at = datetime('now', 'localtime') WHERE id = ?",
            (
                values["our_contract_no"],
                values["party_contract_no"],
                values["contract_name"],
                values["counterparty_name"],
                values["sign_date"],
                values["total_amount"],
                values["paid_amount"],
                values["unpaid_amount"],
                values["is_invoiced"],
                values["invoice_numbers"],
                values["our_owner"],
                values["party_owner"],
                values["remarks"],
                cid,
            ),
        )
        conn.commit()
        return json_out({"id": cid, "updated": True})
    finally:
        conn.close()


@router.delete("/api/contracts/{contract_id}")
def delete_contract(contract_id: str):
    """软删除合同（状态 → deleted），其下 active 附件一并转入回收站。"""
    try:
        cid = parse_int(contract_id, "contract_id")
    except ValueError as exc:
        return err(str(exc))
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM contracts WHERE id = ?", (cid,)).fetchone()
        if row is None:
            return err("合同不存在", 404)
        if row["status"] != "active":
            return err(f"仅 active 合同可删除（当前状态：{row['status']}）")

        active_files = conn.execute(
            "SELECT id FROM attachments WHERE contract_id = ? AND status = 'active'", (cid,)
        ).fetchall()
        missing = fl.missing_files(conn, [f["id"] for f in active_files])
        if missing:
            return err(f"{len(missing)} 个附件的物理文件缺失（数据库与文件系统不一致），操作已取消", 409)
        try:
            for f in active_files:
                fl.mark_deleted(conn, f["id"])
        except fl.LifecycleError as exc:
            return err(str(exc), 409)

        conn.execute(
            "UPDATE contracts SET status = 'deleted', updated_at = datetime('now', 'localtime') WHERE id = ?",
            (cid,),
        )
        conn.commit()
        return json_out({"id": cid, "status": "deleted", "attachments_recycled": len(active_files)})
    finally:
        conn.close()


@router.post("/api/contracts/{contract_id}/restore")
def restore_contract(contract_id: str):
    """从回收站还原合同（可单独还原；一并还原属于其且仍在回收站的附件）。"""
    try:
        cid = parse_int(contract_id, "contract_id")
    except ValueError as exc:
        return err(str(exc))
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM contracts WHERE id = ?", (cid,)).fetchone()
        if row is None:
            return err("合同不存在", 404)
        if row["status"] != "deleted":
            return err(f"仅 deleted 合同可还原（当前状态：{row['status']}）")

        deleted_files = conn.execute(
            "SELECT id FROM attachments WHERE contract_id = ? AND status = 'deleted'", (cid,)
        ).fetchall()
        missing = fl.missing_files(conn, [f["id"] for f in deleted_files])
        if missing:
            return err(f"{len(missing)} 个附件的物理文件缺失（数据库与文件系统不一致），操作已取消", 409)
        try:
            for f in deleted_files:
                fl.restore(conn, f["id"])
        except fl.LifecycleError as exc:
            return err(str(exc), 409)

        conn.execute(
            "UPDATE contracts SET status = 'active', updated_at = datetime('now', 'localtime') WHERE id = ?",
            (cid,),
        )
        conn.commit()
        return json_out({"id": cid, "status": "active", "attachments_restored": len(deleted_files)})
    finally:
        conn.close()


@router.post("/api/contracts/{contract_id}/sync-total")
def sync_total(contract_id: str):
    """【同步至合同金额】把货物清单小计合计回填 total_amount，联动欠款。"""
    try:
        cid = parse_int(contract_id, "contract_id")
    except ValueError as exc:
        return err(str(exc))
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM contracts WHERE id = ?", (cid,)).fetchone()
        if row is None:
            return err("合同不存在", 404)
        if row["status"] != "active":
            return err(f"仅 active 合同可同步总额（当前状态：{row['status']}）")
        total = conn.execute(
            "SELECT COALESCE(SUM(subtotal), 0) AS s FROM contract_items WHERE contract_id = ?", (cid,)
        ).fetchone()["s"]
        total = round(float(total), 2)
        unpaid = round(total - float(row["paid_amount"]), 2)
        conn.execute(
            "UPDATE contracts SET total_amount = ?, unpaid_amount = ?, "
            "updated_at = datetime('now', 'localtime') WHERE id = ?",
            (total, unpaid, cid),
        )
        conn.commit()
        return json_out({"id": cid, "total_amount": total, "unpaid_amount": unpaid})
    finally:
        conn.close()
