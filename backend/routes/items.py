"""货物清单 REST API（SPEC 4.2，FastAPI 移植版；2026-12-28 裁定：仅单行录入，Excel 粘贴已砍）。"""
from __future__ import annotations

import json

from fastapi import APIRouter, Request

from .common import err, get_conn, json_body, json_out, money, parse_int, quantity

router = APIRouter()


@router.get("/api/contracts/{contract_id}/items")
def list_items(contract_id: str):
    try:
        cid = parse_int(contract_id, "contract_id")
    except ValueError as exc:
        return err(str(exc))
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT * FROM contract_items WHERE contract_id = ? ORDER BY sort_order, id", (cid,)
        ).fetchall()
        total = round(sum(float(r["subtotal"]) for r in rows), 2)
        return json_out({"items": [dict(r) for r in rows], "total": total})
    finally:
        conn.close()


@router.put("/api/contracts/{contract_id}/items")
async def replace_items(contract_id: str, request: Request):
    """整单新增/全量替换货物清单（小计服务端权威计算 = 数量 × 单价）。"""
    try:
        cid = parse_int(contract_id, "contract_id")
        payload = await json_body(request)
    except (ValueError, json.JSONDecodeError) as exc:
        return err(str(exc) or "请求体非法")
    rows = payload.get("items", [])
    if not isinstance(rows, list):
        return err("「items」应为数组")

    prepared = []
    for index, raw in enumerate(rows):
        if not isinstance(raw, dict):
            return err(f"第 {index + 1} 行应为对象")
        name = str(raw.get("item_name") or "").strip()
        if not name:
            return err(f"第 {index + 1} 行「货物/服务名称」不能为空")
        try:
            qty = quantity(raw.get("quantity", 0), f"第 {index + 1} 行数量")
            unit_price = money(raw.get("unit_price", 0), f"第 {index + 1} 行单价")
        except ValueError as exc:
            return err(str(exc))
        if unit_price < 0:
            return err(f"第 {index + 1} 行单价不能为负")
        prepared.append(
            {
                "sort_order": index,
                "item_name": name,
                "spec_model": str(raw.get("spec_model") or "").strip(),
                "unit": str(raw.get("unit") or "").strip(),
                "quantity": qty,
                "unit_price": unit_price,
                "subtotal": round(qty * unit_price, 2),  # 服务端权威计算
            }
        )

    conn = get_conn()
    try:
        contract = conn.execute("SELECT id, status FROM contracts WHERE id = ?", (cid,)).fetchone()
        if contract is None:
            return err("合同不存在", 404)
        if contract["status"] != "active":
            return err(f"仅 active 合同可编辑清单（当前状态：{contract['status']}）")

        try:
            conn.execute("BEGIN")
            conn.execute("DELETE FROM contract_items WHERE contract_id = ?", (cid,))
            conn.executemany(
                "INSERT INTO contract_items (contract_id, sort_order, item_name, spec_model, unit, "
                "quantity, unit_price, subtotal) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                [
                    (
                        cid,
                        p["sort_order"],
                        p["item_name"],
                        p["spec_model"],
                        p["unit"],
                        p["quantity"],
                        p["unit_price"],
                        p["subtotal"],
                    )
                    for p in prepared
                ],
            )
            conn.commit()
        except Exception:
            conn.rollback()
            raise

        total = round(sum(p["subtotal"] for p in prepared), 2)
        return json_out({"items": prepared, "count": len(prepared), "total": total})
    finally:
        conn.close()
