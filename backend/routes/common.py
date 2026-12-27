"""路由公共工具（FastAPI 版）：统一 JSON 响应、参数解析、校验助手。

错误响应统一 ``{"error": "..."}`` 结构（与原型一致），HTTP 状态码语义不变。
"""
from __future__ import annotations

import json
import math
import re

from fastapi import Request
from fastapi.responses import JSONResponse

from .. import db


def json_out(payload: dict, status: int = 200) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content=payload,
    )


def err(message: str, status: int = 400) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": message})


async def json_body(request: Request) -> dict:
    """读取 JSON 请求体；非法 JSON 时抛 ValueError，由路由转 400。"""
    raw = await request.body()
    if not raw:
        return {}
    data = json.loads(raw.decode("utf-8"))
    if not isinstance(data, dict):
        raise ValueError("请求体应为 JSON 对象")
    return data


def get_conn():
    return db.connect()


def query_str(request: Request, name: str, default: str = "") -> str:
    """读取查询参数（UTF-8 已还原）。"""
    value = request.query_params.get(name, default)
    return str(value).strip() if value is not None else default


def parse_int(value, name: str = "id") -> int:
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        raise ValueError(f"「{name}」应为整数")


def money(value, name: str = "金额") -> float:
    """金额统一为 float（保留 2 位小数，允许千分位逗号；拒绝 NaN/Inf）。"""
    if value is None or value == "":
        return 0.0
    try:
        result = float(str(value).replace(",", "").strip())
    except (TypeError, ValueError):
        raise ValueError(f"「{name}」应为数字")
    if not math.isfinite(result):
        raise ValueError(f"「{name}」应为有限数值")
    return round(result, 2)


def quantity(value, name: str = "数量") -> float:
    """数量：非负有限浮点（不按金额取整，允许三位小数等）。"""
    if value is None or value == "":
        return 0.0
    try:
        result = float(str(value).replace(",", "").strip())
    except (TypeError, ValueError):
        raise ValueError(f"「{name}」应为数字")
    if not math.isfinite(result):
        raise ValueError(f"「{name}」应为有限数值")
    if result < 0:
        raise ValueError(f"「{name}」不能为负")
    return result


def escape_like(text: str) -> str:
    """LIKE 模式转义（% / _ 按字面匹配，配合 ESCAPE 子句使用）。"""
    return re.sub(r"([%_\\])", r"\\\1", str(text))
