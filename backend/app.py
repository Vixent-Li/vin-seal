"""微章（VIN-Seal）FastAPI 应用工厂：路由注册 + 前端静态托管 + 库初始化。

运行形态：PyWebView 桌面壳（`stack.backend="pywebview"`）——本应用由桌面宿主
（main.py）在 127.0.0.1 内嵌端口拉起，静态资源为 Next.js 静态导出产物 frontend/out。
"""
from __future__ import annotations

from fastapi import FastAPI
from fastapi.responses import HTMLResponse, JSONResponse
from starlette.staticfiles import StaticFiles

from . import config, schema
from . import db as dbmod
from .routes import attachments, contracts, health, items, system, update


def init_database() -> None:
    config.ensure_dirs()
    conn = dbmod.connect()
    try:
        schema.init_db(conn)
    finally:
        conn.close()


def create_app() -> FastAPI:
    app = FastAPI(title="VIN-Seal", docs_url=None, redoc_url=None, openapi_url=None)

    # 业务路由先注册（/api/*），静态托管兜底在后（约定顺序敏感）
    for router in (health.router, contracts.router, items.router, attachments.router, system.router, update.router):
        app.include_router(router)

    _register_frontend(app)
    return app


def _register_frontend(app: FastAPI) -> None:
    """托管前端静态产物（PyWebView 加载 index.html 起步）。"""
    index_file = config.FRONTEND_DIST / "index.html"
    if index_file.is_file():
        app.mount("/", StaticFiles(directory=str(config.FRONTEND_DIST), html=True), name="frontend")
    else:
        @app.get("/")
        def frontend_missing():
            return HTMLResponse(
                status_code=200,
                content=(
                    "<!doctype html><html lang='zh'><head><meta charset='utf-8'>"
                    "<title>VIN-Seal 微章</title></head>"
                    "<body style='font:15px/1.6 sans-serif;padding:40px;color:#2c2925'>"
                    "<h2>VIN-Seal 微章 · 后端已就绪</h2>"
                    "<p>前端静态产物尚未构建（P2 迁移中）。请先执行：<code>npm --prefix frontend run build</code></p>"
                    "<p>Backend ready. Frontend build pending (P2).</p>"
                    "</body></html>"
                ),
            )
