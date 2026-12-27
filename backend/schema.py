"""建表 DDL 与种子数据（SPEC 第 4 节）。

注意（ADR-005）：SPEC 4.3 中"合同级 custom_doc_headers JSON"方案已被
"全局模板累加制"取代——单据表头统一存 ``doc_columns``，所有合同同步展示。
"""
from __future__ import annotations

import sqlcipher3

DDL_CONTRACTS = """
CREATE TABLE IF NOT EXISTS contracts (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    our_contract_no  TEXT    NOT NULL,                              -- 我方合同编号（等宽字体展示）
    party_contract_no TEXT,                                         -- 对方合同编号
    contract_name    TEXT    NOT NULL,                              -- 合同名称（高权重检索）
    counterparty_name TEXT   NOT NULL,                              -- 对方单位名称（核心补全/高权重检索）
    sign_date        TEXT    NOT NULL,                              -- 签订日期 YYYY-MM-DD
    total_amount     REAL    NOT NULL DEFAULT 0,                    -- 合同金额
    paid_amount      REAL    NOT NULL DEFAULT 0,                    -- 已付金额
    unpaid_amount    REAL    NOT NULL DEFAULT 0,                    -- 欠款金额（自动计算，可微调）
    is_invoiced      INTEGER NOT NULL DEFAULT 0 CHECK (is_invoiced IN (0, 1)),
    invoice_numbers  TEXT,                                          -- 发票号 JSON 数组，可空
    our_owner        TEXT    NOT NULL,                              -- 我方负责人
    party_owner      TEXT,                                          -- 对方负责人
    remarks          TEXT,                                          -- 备注
    status           TEXT    NOT NULL DEFAULT 'active'
                           CHECK (status IN ('active', 'deleted', 'purged')),
    created_at       TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at       TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);
"""

DDL_CONTRACT_ITEMS = """
CREATE TABLE IF NOT EXISTS contract_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    item_name   TEXT    NOT NULL,                                   -- 货物/服务名称
    spec_model  TEXT,                                               -- 规格型号
    unit        TEXT,                                               -- 单位
    quantity    REAL    NOT NULL DEFAULT 0,                         -- 数量
    unit_price  REAL    NOT NULL DEFAULT 0,                         -- 单价
    subtotal    REAL    NOT NULL DEFAULT 0,                         -- 小计（数量 × 单价）
    created_at  TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at  TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);
"""

DDL_DOC_COLUMNS = """
CREATE TABLE IF NOT EXISTS doc_columns (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    column_key TEXT    NOT NULL UNIQUE,                             -- 文件系统安全的稳定标识
    label      TEXT    NOT NULL,                                    -- 表头显示名（如：发货单）
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_default INTEGER NOT NULL DEFAULT 0,                          -- 1 = 预置列，禁止删除
    created_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);
"""

DDL_ATTACHMENTS = """
CREATE TABLE IF NOT EXISTS attachments (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    contract_id       INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
    column_key        TEXT    NOT NULL REFERENCES doc_columns(column_key),
    original_filename TEXT    NOT NULL,                             -- 用户原始文件名
    stored_name       TEXT    NOT NULL,                             -- uuid 物理文件名
    rel_path          TEXT    NOT NULL,                             -- 相对 data/ 的 POSIX 路径
    file_hash         TEXT,                                        -- SHA-256（预览缓存键）
    file_size         INTEGER NOT NULL DEFAULT 0,
    status            TEXT    NOT NULL DEFAULT 'active'
                              CHECK (status IN ('active', 'deleted', 'purged')),
    created_at        TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at        TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);
"""

DDL_SETTINGS = """
CREATE TABLE IF NOT EXISTS settings (
    key        TEXT NOT NULL PRIMARY KEY,                            -- 设置键（如 prefs）
    value      TEXT NOT NULL,                                        -- JSON 序列化值
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
"""

DDL_INDEXES = """
CREATE INDEX IF NOT EXISTS idx_contracts_status    ON contracts(status);
CREATE INDEX IF NOT EXISTS idx_contracts_party     ON contracts(counterparty_name);
CREATE INDEX IF NOT EXISTS idx_contracts_our_no     ON contracts(our_contract_no);
CREATE INDEX IF NOT EXISTS idx_items_contract      ON contract_items(contract_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_attachments_contract ON attachments(contract_id);
CREATE INDEX IF NOT EXISTS idx_attachments_column   ON attachments(column_key);
"""

# 预置单据表头（ADR-005：全局模板累加制，自定义列由用户新增后沉淀进来）
DEFAULT_DOC_COLUMNS = (
    ("delivery_note", "发货单", 0),
    ("acceptance_note", "验收单", 1),
)


def init_db(conn: sqlcipher3.Connection) -> None:
    """建表、建索引、种子默认单据表头（幂等）。"""
    conn.executescript(DDL_CONTRACTS + DDL_CONTRACT_ITEMS + DDL_DOC_COLUMNS + DDL_ATTACHMENTS + DDL_SETTINGS + DDL_INDEXES)
    for column_key, label, sort_order in DEFAULT_DOC_COLUMNS:
        conn.execute(
            "INSERT OR IGNORE INTO doc_columns (column_key, label, sort_order, is_default) VALUES (?, ?, ?, 1)",
            (column_key, label, sort_order),
        )
    conn.commit()
