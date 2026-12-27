[English](README.md) | [简体中文](README.zh-CN.md)

<p align="center">
  <img src="logo.svg" alt="VIN-Seal logo" width="88" height="88">
</p>

<h1 align="center">VIN-Seal</h1>

<p align="center">合同单据管理器 · Contract & receipt manager</p>

---

一款整理合同、单据与发票的桌面应用。数据全部保存在本机的加密数据库里，不联网。

**Beta 0.1.0** · Windows 10/11 · MIT License

## 功能

- **合同管理** —— 合同的新建、编辑、检索；清单一改，总额与未付自动更新。
- **清单与表头** —— 带单价的货物明细，发票号等表头字段。
- **附件** —— 文件在「在用 / 回收站 / 归档」三态间流转，不会误删。
- **加密存储** —— 本地数据库 AES-256 加密。
- **导出** —— 需要对外时，把解密库与附件打包到导出目录。
- **安全删除** —— 删除进回收站可随时恢复。
- **中英双语** —— English / 简体中文。
- **自动更新** —— 自动检查 GitHub Releases 的新版本并完成安装。

## 安装

1. 从 [Releases](https://github.com/Vixent-Li/vin-seal/releases) 下载 `VIN-Seal-v0.1.2-win64.zip`，解压到任意位置。
2. 如应用提示，运行一次 `install-redist.ps1` 安装 WebView2 Runtime / VC++ x64。
3. 运行 `VIN-Seal.exe`。数据保存在旁边的 `data/` 文件夹里。

## 开发

```powershell
python -m venv backend\.venv
backend\.venv\Scripts\pip install -r backend\requirements.txt
cd frontend ; npm install ; npm run dev
```

打包与发布说明见 [`packaging/README.md`](packaging/README.md)。

## 许可

MIT，详见 [LICENSE](LICENSE)。© 2026 VINLAB。
