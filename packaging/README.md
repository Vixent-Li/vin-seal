# VIN-Seal 打包发布（packaging/）

> 桌面壳子项目打包四件套（参照 vin-mica/packaging 模板）。**PowerShell 脚本必须 UTF-8 带 BOM**（防 powershell.exe 误读中文）。

| 文件 | 用途 |
| --- | --- |
| `vin-seal.spec` | PyInstaller onedir 窗口模式打包定义（backend + frontend/out + manifest 入包） |
| `build-package.ps1` | 全流水线：门禁→冒烟 46 项→静态导出→打包→产物校验（exe/315 片字库/像素字体/零外链）→zip+SHA256 |
| `install-redist.ps1` | 运行库检测与静默安装（WebView2 / VC++ x64，二进制取 VINLAB 根 `redist/`） |
| `README.md` | 本说明 |

## 用法

```powershell
cd projects\vin-seal
.\packaging\build-package.ps1              # 全流程（推荐）
.\packaging\build-package.ps1 -SkipSmoke   # 跳过业务冒烟（不推荐）
.\packaging\build-package.ps1 -PackOnly    # 只重新打包并校验
```

产物：`dist\VIN-Seal\`（便携目录，`data/` 用户数据在 exe 同级）；发布物 `release\VIN-Seal-v<版本>-win64.zip` + `.sha256` + `install-redist.ps1`。

## 运行前置（目标机）

- WebView2 Runtime（Win11 自带；缺失用 `install-redist.ps1` 或随包 Bootstrapper 静默装）；
- VC++ x64 运行库（缺失同上）；
- 其余全部随包，离线可用（L1 零外链校验内建于流水线）。

## 发布规范（GitHub Releases · 自动更新通道 A）

> 应用内「检查更新 / 自动更新」按本规范取版本与发布包（`backend/services/updater.py`，协议见工作区 `docs/update-design.md`）。

- **仓库**：`https://github.com/Vixent-Li/vin-seal`（公开仓库，检查免鉴权，限额 60 次/时/IP）；
- **tag**：`v0.1.0`（release 标题写 `Beta 0.1.0`；更新器按数字版本比对，tag 写 `Beta 0.1.0` 也兼容）；
- **必备资产**（与 build-package.ps1 产物同名，缺一不可；资产名永远用数字版本）：
  - `VIN-Seal-v0.1.0-win64.zip`（便携包：顶层 `VIN-Seal/` = exe + `_internal/`）
  - `VIN-Seal-v0.1.0-win64.zip.sha256`（`hash  文件名` 格式）
- **更新日志**写入 release body（应用内更新弹窗展示）；
- 便携包走**通道 A**：应用内 PowerShell 自更新（备份→覆盖→重启→失败回滚，`data/` 永不触碰）；
- 通道 B（`setup.exe` 静默升级）待 setup.exe 落地后启用，届时 release 增挂 `setup.exe` 资产。
