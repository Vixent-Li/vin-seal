"""解密口令生命周期：默认口令检测 / 强制首用变更 / 设置内变更（SQLCipher rekey）。

规则（2026-12-28 用户裁定）：
- 出厂默认口令仅用于首次启动建库；**首次使用强制变更**（前端不可关闭引导框），
  并明示「口令丢失无法找回」+ 提供复制按钮 + 建议使用自己一定记得住的密码；
- 设置页可凭**原口令**变更新口令；
- 变更 = SQLCipher ``PRAGMA rekey`` 全库重加密 + ``data/config.json`` 落盘，
  变更后以新口令复核可开，失败即抛错（旧口令文件不动，数据不受损）。
"""
from __future__ import annotations

from .. import config, db


class PassphraseError(ValueError):
    """口令变更失败（原口令不正确 / 新口令不合规），message 可直接展示给用户。"""


def is_default() -> bool:
    """当前口令是否仍为出厂默认（= 首次使用，需强制变更）。"""
    return config.load_passphrase() == config.DEFAULT_PASSPHRASE


def change_passphrase(old: str, new: str) -> dict:
    """变更解密口令。

    首次使用（仍为默认口令）时不要求原口令；其余场景原口令必须匹配。
    新口令：非空、去首尾空白、不得与原口令相同、不得为出厂默认。
    """
    old = str(old or "")
    new = str(new or "").strip()
    current = config.load_passphrase()
    first_use = current == config.DEFAULT_PASSPHRASE

    if not first_use and old != current:
        raise PassphraseError("原口令不正确")
    if not new:
        raise PassphraseError("新口令不能为空")
    if new == config.DEFAULT_PASSPHRASE:
        raise PassphraseError("新口令不能使用出厂默认口令")
    if new == current:
        raise PassphraseError("新口令与原口令相同")

    conn = db.connect()  # 以当前口令打开
    try:
        db.rekey(conn, new)
    finally:
        conn.close()

    # 复核：新口令必须能打开，失败则回写旧口令配置（库已换密，此步只兜底配置）
    try:
        probe = db.connect(passphrase=new)
        probe.execute("SELECT count(*) FROM sqlite_master")
        probe.close()
    except Exception as exc:  # noqa: BLE001
        raise PassphraseError(f"口令变更后复核失败：{exc}") from exc

    config.save_passphrase(new)
    return {"changed": True, "is_default": False}
