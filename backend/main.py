"""桌面宿主启动器（vin.manifest.json `dev_backend` 约定：cwd = backend/，直跑 main.py）。

加父目录进 sys.path 使 ``backend`` 包导入成立，业务逻辑见 backend/desktop.py。
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from backend.desktop import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
