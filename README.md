[English](README.md) | [简体中文](README.zh-CN.md)

<p align="center">
  <img src="logo.svg" alt="VIN-Seal logo" width="88" height="88">
</p>

<h1 align="center">VIN-Seal</h1>

<p align="center">Contract & receipt manager · 合同单据管理器</p>

---

A desktop app for keeping contracts, receipts and invoices in order. Everything is stored locally in an encrypted database; nothing goes online.

**Beta 0.1.0** · Windows 10/11 · MIT License

## Features

- **Contract management** — create, edit and search contracts; totals and outstanding amounts update as line items change.
- **Line items & headers** — goods lists with unit prices, invoice numbers and other header fields.
- **Attachments** — files move between active, recycle bin and archive states, and are never deleted by accident.
- **Encrypted storage** — the local database is AES-256 encrypted.
- **Export** — pack the decrypted database and attachments into an export folder when you need to share.
- **Safe deletes** — a recycle bin keeps everything recoverable.
- **Bilingual** — English and 简体中文.
- **Auto-update** — checks GitHub Releases for new versions and installs them for you.

## Install

1. Download `VIN-Seal-v0.1.0-win64.zip` from [Releases](https://github.com/Vixent-Li/vin-seal/releases) and unzip it anywhere.
2. If the app asks, run `install-redist.ps1` once to install WebView2 Runtime / VC++ x64.
3. Run `VIN-Seal.exe`. Your data lives in the `data/` folder next to it.

## Development

```powershell
python -m venv backend\.venv
backend\.venv\Scripts\pip install -r backend\requirements.txt
cd frontend ; npm install ; npm run dev
```

More on packaging and releases: [`packaging/README.md`](packaging/README.md).

## License

MIT — see [LICENSE](LICENSE). © 2026 VINLAB.
