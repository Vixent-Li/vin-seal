"""健康探测路由。"""
from __future__ import annotations

from fastapi import APIRouter

from .common import json_out

router = APIRouter()


@router.get("/api/health")
def health():
    return json_out({"status": "ok", "service": "vin-seal-backend"})
