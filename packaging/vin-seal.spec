# -*- mode: python ; coding: utf-8 -*-
"""VIN-Seal 微章打包（PyInstaller onedir + 窗口模式）。

- 打包内容两段：backend/（含 assets）+ frontend/out（Next 静态导出），由
  backend/config.py 的路径锚定统一寻址：资源在 ``_internal``，用户数据在
  exe 同级 ``data/``（便携目录，可整体拷走）；
- vin.manifest.json 一并入包（冻结态端口事实源，缺省 8102）；
- exe 图标 = backend/assets/vin-seal.ico（品牌渐变字标砖）；
- 运行时前置：WebView2 Runtime + VC++ x64，见 packaging/install-redist.ps1。
"""
from pathlib import Path

ROOT = Path(SPECPATH).resolve().parent  # projects/vin-seal（SPECPATH = spec 所在目录 packaging/）

a = Analysis(
    [str(ROOT / "backend" / "main.py")],
    pathex=[str(ROOT)],
    binaries=[],
    datas=[
        (str(ROOT / "backend" / "assets"), "backend/assets"),
        (str(ROOT / "frontend" / "out"), "frontend/out"),
        (str(ROOT / "vin.manifest.json"), "."),
    ],
    hiddenimports=[
        "webview",
        "webview.platforms.winforms",
        "webview.platforms.edgechromium",
        "webview.platforms.win32",
        "clr",
        "pythonnet",
        "clr_loader",
        "uvicorn",
        "uvicorn.logging",
        "uvicorn.server",
        "uvicorn.loops",
        "uvicorn.loops.auto",
        "uvicorn.loops.asyncio",
        "uvicorn.protocols",
        "uvicorn.protocols.http",
        "uvicorn.protocols.http.auto",
        "uvicorn.protocols.http.h11_impl",
        "uvicorn.protocols.http.httptools_impl",
        "uvicorn.protocols.websockets",
        "uvicorn.protocols.websockets.auto",
        "uvicorn.protocols.websockets.websockets_impl",
        "uvicorn.lifespan",
        "uvicorn.lifespan.on",
        "uvicorn.lifespan.off",
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=["tkinter", "unittest", "pydoc"],
    noarchive=False,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="VIN-Seal",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
    disable_windowed_traceback=False,
    icon=str(ROOT / "backend" / "assets" / "vin-seal.ico"),
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    name="VIN-Seal",
)
