r"""微章（VIN-Seal）业务冒烟回归（P4，临时数据目录、零用户数据接触）。

用法（cwd = projects/vin-seal）：
    backend/.venv/Scripts/python.exe scripts/smoke_test.py

覆盖：加密库初始化 / 合同 CRUD 与校验 / 货物清单 / 单据表头（ADR-005）/
附件上传下载与三级状态机（active→deleted→purged）/ 回收站级联 / 搜索分页 /
偏好持久化 / 系统信息 / 明文导出。输出 [PASS]/[FAIL] 清单，非 0 退出码即失败。
"""
from __future__ import annotations

import json
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

# 关键：先重定向数据目录再 import 后端（config 在 import 期读环境变量），不碰真实 data/
TMP_DATA = Path(tempfile.mkdtemp(prefix="vin-seal-smoke-"))
os.environ["VIN_SEAL_DATA_DIR"] = str(TMP_DATA)

from backend.app import create_app, init_database  # noqa: E402

RESULTS: list[tuple[str, bool, str]] = []


def check(label: str, ok: bool, detail: str = "") -> None:
    RESULTS.append((label, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {label}" + (f"  {detail}" if detail and not ok else ""))


def main() -> int:
    from fastapi.testclient import TestClient

    init_database()
    client = TestClient(create_app())

    # ---------------- 基础与系统 ----------------
    check("初始化加密库（临时目录）", (TMP_DATA / "vin-seal.db").is_file())
    r = client.get("/api/health")
    check("GET /api/health", r.status_code == 200 and r.json().get("status") == "ok")
    r = client.get("/api/system/info")
    info = r.json() if r.status_code == 200 else {}
    check("GET /api/system/info", r.status_code == 200 and info.get("app") == "VIN-Seal")
    check("数据库为 SQLCipher AES-256", "AES-256" in str(info.get("cipher", "")), str(info.get("cipher")))
    check("数据目录锚定临时目录", str(TMP_DATA) in str(info.get("data_dir", "")), str(info.get("data_dir")))
    r = client.get("/api/system/env")
    check("GET /api/system/env（WebView2 自检）", r.status_code == 200 and "webview2" in r.json())

    # ---------------- 偏好持久化 ----------------
    r = client.put("/api/system/preferences", json={"ui": {"theme": "dark", "timezone": "Asia/Tokyo", "sidebarCollapsed": True}})
    check("PUT /api/system/preferences", r.status_code == 200)
    prefs = client.get("/api/system/preferences").json().get("prefs", {})
    check("偏好写读一致（主题/时区/收起）",
          prefs.get("ui", {}).get("theme") == "dark" and prefs.get("ui", {}).get("timezone") == "Asia/Tokyo"
          and prefs.get("ui", {}).get("sidebarCollapsed") is True, json.dumps(prefs, ensure_ascii=False))

    # ---------------- 单据表头（ADR-005） ----------------
    r = client.get("/api/doc-columns")
    cols = r.json().get("items", [])
    check("预设单据表头存在（发货单/验收单）", len(cols) >= 2 and any(c["is_default"] for c in cols), str(len(cols)))
    r = client.post("/api/doc-columns", json={"label": "增补协议"})
    check("新增自定义表头", r.status_code == 201, r.text[:80])
    col_key = r.json().get("column_key", "") if r.status_code == 201 else ""
    r = client.post("/api/doc-columns", json={"label": "增补协议"})
    check("重名表头拒绝", r.status_code == 400)
    default_key = next((c["column_key"] for c in cols if c["is_default"]), "")
    r = client.delete(f"/api/doc-columns/{default_key}")
    check("预设表头不可删", r.status_code == 400)

    # ---------------- 合同：创建与校验 ----------------
    base = {
        "our_contract_no": "SEAL-2026-001",
        "party_contract_no": "对方-001",
        "contract_name": "冒烟测试合同",
        "counterparty_name": "冒烟对方单位",
        "sign_date": "2026-12-28",
        "total_amount": 1000,
        "paid_amount": 300,
        "our_owner": "VINLAB",
        "party_owner": "张三",
        "remarks": "P4 冒烟",
    }
    r = client.post("/api/contracts", json=base)
    check("创建合同", r.status_code == 201, r.text[:80])
    cid = r.json().get("id")

    bad = dict(base, our_contract_no="SEAL-2026-002", our_owner="")
    r = client.post("/api/contracts", json=bad)
    check("必填缺失拒绝", r.status_code == 400)
    bad = dict(base, our_contract_no="SEAL-2026-003", sign_date="2026/12/28")
    r = client.post("/api/contracts", json=bad)
    check("非法日期拒绝", r.status_code == 400)
    bad = dict(base, our_contract_no="SEAL-2026-004", is_invoiced="yes")
    r = client.post("/api/contracts", json=bad)
    check("非法开票标记拒绝", r.status_code == 400)

    r = client.post("/api/contracts", json=dict(base, our_contract_no="SEAL-2026-005", is_invoiced=1,
                                                invoice_numbers="INV-001，INV-002; INV-003"))
    cid2 = r.json().get("id")
    row = client.get(f"/api/contracts/{cid2}").json().get("contract", {})
    inv = json.loads(row.get("invoice_numbers") or "[]")
    check("发票号多值归一（全角/分号分隔）", inv == ["INV-001", "INV-002", "INV-003"], str(inv))
    check("欠款自动计算（1000-300）", abs(row.get("unpaid_amount", 0) - 700) < 0.001, str(row.get("unpaid_amount")))

    # ---------------- 合同：读取与更新 ----------------
    r = client.get(f"/api/contracts/{cid}")
    body = r.json() if r.status_code == 200 else {}
    check("读取合同详情（含表头分组）", r.status_code == 200 and "doc_groups" in body)
    upd = dict(base, our_contract_no="SEAL-2026-001", contract_name="冒烟测试合同（改）", paid_amount=500)
    r = client.put(f"/api/contracts/{cid}", json=upd)
    check("更新合同", r.status_code == 200 and r.json().get("updated") is True)
    row = client.get(f"/api/contracts/{cid}").json()["contract"]
    check("更新后发票号继承（未携带键）", row.get("invoice_numbers") in (None, "[]"), str(row.get("invoice_numbers")))
    r = client.put("/api/contracts/99999", json=upd)
    check("更新不存在合同 404", r.status_code == 404)

    # ---------------- 货物清单 ----------------
    items = [
        {"item_name": "货物甲", "spec_model": "A 型", "unit": "台", "quantity": 2, "unit_price": 300},
        {"item_name": "货物乙", "spec_model": "B 型", "unit": "件", "quantity": 3.5, "unit_price": 80},
    ]
    r = client.put(f"/api/contracts/{cid}/items", json={"items": items})
    check("整单写入货物清单", r.status_code == 200 and r.json().get("total") == 880.0, r.text[:80])
    r = client.put(f"/api/contracts/{cid}/items", json={"items": [{"item_name": "", "quantity": 1, "unit_price": 1}]})
    check("空名称行拒绝", r.status_code == 400)
    r = client.put(f"/api/contracts/{cid}/items", json={"items": [{"item_name": "负数", "quantity": -1, "unit_price": 1}]})
    check("负数量拒绝", r.status_code == 400)
    r = client.post(f"/api/contracts/{cid}/sync-total")
    check("同步至合同金额（880，欠 380）",
          r.status_code == 200 and r.json().get("total_amount") == 880.0 and r.json().get("unpaid_amount") == 380.0,
          r.text[:80])

    r = client.get("/api/contracts/owners")
    owners = r.json() if r.status_code == 200 else {}
    check("历史录入人字典", "VINLAB" in owners.get("our_owners", []) and "冒烟对方单位" in owners.get("counterparty_names", []))

    # ---------------- 搜索与分页 ----------------
    r = client.get("/api/contracts?q=SEAL-2026&status=active&page_size=all")
    check("搜索命中", r.status_code == 200 and r.json().get("total", 0) >= 2, str(r.json().get("total")))
    r = client.get("/api/contracts?status=zzz")
    check("非法 status 拒绝", r.status_code == 400)
    r = client.get("/api/contracts/owners")
    check("GET /api/contracts/owners 稳定", r.status_code == 200)

    # ---------------- 附件：上传 / 下载 / 三级状态机 ----------------
    r = client.post(f"/api/contracts/{cid}/attachments",
                    data={"column_key": col_key},
                    files=[("files", ("测试文件.txt", b"hello vin-seal", "text/plain")),
                           ("files", ("b.txt", b"second", "text/plain"))])
    check("上传附件（2 件）", r.status_code == 201 and r.json().get("count") == 2, r.text[:80])
    aids = r.json().get("ids", [])
    aid = aids[0] if aids else 0

    r = client.get(f"/api/attachments/{aid}/download")
    check("下载附件（含 RFC5987 文件名）",
          r.status_code == 200 and "filename*=UTF-8" in r.headers.get("content-disposition", ""), r.text[:60])

    r = client.delete(f"/api/attachments/{aid}")
    check("删除附件（active→deleted）", r.status_code == 200 and r.json().get("status") == "deleted")
    r = client.delete(f"/api/attachments/{aid}")
    check("重复删除拒绝（409）", r.status_code == 409)
    r = client.get("/api/recycle-bin")
    rb = r.json()
    check("回收站可见（1 件）", r.status_code == 200 and rb.get("total") == 1, str(rb.get("total")))
    r = client.post(f"/api/attachments/{aid}/restore")
    check("还原附件（deleted→active）", r.status_code == 200 and r.json().get("status") == "active")

    r = client.delete(f"/api/doc-columns/{col_key}")
    check("有活跃附件的表头不可删（ADR-005）", r.status_code == 400, r.text[:80])

    # 再删两件 → 清空回收站 → purged
    for x in aids:
        client.delete(f"/api/attachments/{x}")
    r = client.post("/api/recycle-bin/empty")
    check("清空回收站（deleted→purged）", r.status_code == 200 and r.json().get("purged") == 2, r.text[:60])
    r = client.get(f"/api/attachments/{aid}/download")
    check("归档件下载 410", r.status_code == 410)
    r = client.delete(f"/api/doc-columns/{col_key}")
    check("归档件在列则表头不可删（数据保护）", r.status_code == 400, r.text[:80])

    # ---------------- 合同级联软删除 ----------------
    r = client.delete(f"/api/contracts/{cid2}")
    check("软删除合同（级联附件入回收站）", r.status_code == 200 and r.json().get("status") == "deleted")
    r = client.get("/api/contracts?status=deleted")
    check("回收态列表可见", r.status_code == 200 and r.json().get("total", 0) >= 1)
    r = client.post(f"/api/contracts/{cid2}/restore")
    check("还原合同（级联附件归位）", r.status_code == 200 and r.json().get("status") == "active")

    # ---------------- 明文导出 ----------------
    dest = TMP_DATA / "export_out"
    r = client.post("/api/system/export", json={"dest_dir": str(dest)})
    ok = r.status_code == 200 and r.json().get("ok") is not False
    check("导出明文数据库 + 附件归档包", ok, r.text[:80])
    db_copy = list(dest.glob("*.db")) + list(dest.rglob("*.db"))
    check("导出物含明文库", ok and len(db_copy) >= 1, str(dest))
    r = client.post("/api/system/export", json={"dest_dir": str(TMP_DATA / "export_out2")})
    check("二次导出幂等可用", r.status_code == 200)

    # ---------------- 审计回归（2026-12-28 CRUD 缺陷修复） ----------------
    reg = {
        "our_contract_no": "SEAL-REG-001",
        "party_contract_no": "",
        "contract_name": "审计回归 100%达成",
        "counterparty_name": "回归单位",
        "sign_date": "2026-12-28",
        "total_amount": 1000,
        "paid_amount": 400,
        "unpaid_amount": 600,
        "is_invoiced": 0,
        "invoice_numbers": [],
        "our_owner": "VINLAB",
        "party_owner": "",
        "remarks": "",
    }
    r = client.post("/api/contracts", json=reg)
    rid = r.json().get("id")
    check("回归：建合同", bool(rid) and r.status_code in (200, 201), r.text[:80])

    # M4：不带 unpaid_amount 的编辑保留手工微调
    r = client.put(f"/api/contracts/{rid}", json={**reg, "unpaid_amount": 123})
    check("回归：欠款手工微调", r.status_code == 200, r.text[:80])
    edited = {**reg, "total_amount": 3000}
    edited.pop("unpaid_amount")  # 不携带该键：应继承微调值
    r = client.put(f"/api/contracts/{rid}", json=edited)
    detail = client.get(f"/api/contracts/{rid}").json().get("contract", {})
    check("回归：缺省编辑不覆盖欠款微调（M4）",
          r.status_code == 200 and detail.get("unpaid_amount") == 123, f"unpaid={detail.get('unpaid_amount')}")

    # M3：金额有限值校验 + 数量小数不截断
    r = client.post("/api/contracts", json={**reg, "our_contract_no": "SEAL-REG-NAN", "total_amount": "nan"})
    check("回归：NaN 金额拒绝（M3）", r.status_code >= 400, r.text[:80])
    r = client.post("/api/contracts", json={**reg, "our_contract_no": "SEAL-REG-INF", "total_amount": "1e309"})
    check("回归：Inf 金额拒绝（M3）", r.status_code >= 400, r.text[:80])
    r = client.put(f"/api/contracts/{rid}/items", json={"items": [
        {"item_name": "小数量件", "spec_model": "", "unit": "件", "quantity": 0.005, "unit_price": 100}]})
    items = client.get(f"/api/contracts/{rid}").json().get("items", [])
    check("回归：数量保留三位小数（M3）",
          r.status_code == 200 and items and abs(items[0]["quantity"] - 0.005) < 1e-9, str(items[:1]))

    # L1：LIKE 通配符转义（搜 % 只命中字面 %）
    r = client.get("/api/contracts", params={"q": "%", "status": "active", "page_size": "all"})
    hits = r.json().get("items", [])
    check("回归：搜索 % 按字面匹配（L1）",
          any(h["id"] == rid for h in hits) and all("%" in (h["contract_name"] + h["our_contract_no"]) for h in hits),
          f"hits={len(hits)}")

    # M2：附件不得还原进回收站合同（父合同守卫）
    r = client.post(f"/api/contracts/{rid}/attachments", data={"column_key": col_key},
                    files=[("files", ("级联.txt", b"cascade", "text/plain"))])
    fa = (r.json().get("ids") or [0])[0]
    r = client.delete(f"/api/contracts/{rid}")
    check("回归：合同入回收站（含附件级联）", r.status_code == 200)
    r = client.post(f"/api/attachments/{fa}/restore")
    check("回归：附件不得还原进回收站合同（M2）", r.status_code >= 400, r.text[:80])

    # M1：回收态合同拒绝写操作
    r = client.put(f"/api/contracts/{rid}", json={**reg, "contract_name": "改名尝试"})
    check("回归：回收态合同拒绝编辑（M1）", r.status_code >= 400, r.text[:80])
    r = client.post(f"/api/contracts/{rid}/sync-total")
    check("回归：回收态合同拒绝同步总额（M1）", r.status_code >= 400, r.text[:80])

    # H1：清空回收站 → deleted 合同一并 purged（与前端承诺一致）
    r = client.post("/api/recycle-bin/empty")
    check("回归：清空回收站含合同 purged（H1）",
          r.status_code == 200 and r.json().get("contracts_purged", 0) >= 1, r.text[:80])
    r = client.get("/api/contracts?status=deleted")
    check("回归：清空后回收站无合同", all(c["id"] != rid for c in r.json().get("items", [])))
    r = client.post(f"/api/contracts/{rid}/restore")
    check("回归：purged 合同不可还原（H1）", r.status_code >= 400, r.text[:80])

    # H2：物理文件缺失 → 删除合同返回结构化错误而非 500
    r = client.post("/api/contracts", json={**reg, "our_contract_no": "SEAL-REG-MISS"})
    mid = r.json().get("id")
    r = client.post(f"/api/contracts/{mid}/attachments", data={"column_key": col_key},
                    files=[("files", ("缺文件.txt", b"gone soon", "text/plain"))])
    mids = r.json().get("ids", [])
    if mids:
        rows = client.get("/api/attachments", params={"contract_id": mid}).json().get("items", [])
        for row in rows:
            (TMP_DATA / row["rel_path"]).unlink(missing_ok=True)
    r = client.delete(f"/api/contracts/{mid}")
    check("回归：缺文件删除合同返回 4xx（H2）", 400 <= r.status_code < 500, r.text[:80])

    # ---------------- 解密口令（默认口令 + 首用强制变更 + 设置变更） ----------------
    from backend import config as cfg
    from backend import db as dbmod

    check("出厂默认口令为 admin", cfg.DEFAULT_PASSPHRASE == "admin")
    info = client.get("/api/system/info").json()
    check("首用：passphrase_is_default=true", info.get("passphrase_is_default") is True, str(info.get("passphrase_is_default")))
    r = client.post("/api/system/passphrase", json={"old_password": "", "new_password": "新口令甲"})
    check("首用变更不校验原口令", r.status_code == 200 and r.json().get("changed") is True, r.text[:80])
    info = client.get("/api/system/info").json()
    check("变更后 passphrase_is_default=false", info.get("passphrase_is_default") is False)
    r = client.post("/api/system/passphrase", json={"old_password": "wrong", "new_password": "新口令乙"})
    check("原口令错误拒绝", r.status_code >= 400, r.text[:80])
    r = client.post("/api/system/passphrase", json={"old_password": "新口令甲", "new_password": "admin"})
    check("新口令禁止出厂默认", r.status_code >= 400, r.text[:80])
    r = client.post("/api/system/passphrase", json={"old_password": "新口令甲", "new_password": "新口令乙"})
    check("凭原口令变更成功", r.status_code == 200, r.text[:80])
    probe = dbmod.connect(passphrase="新口令乙")
    n = probe.execute("SELECT count(*) FROM sqlite_master").fetchone()[0]
    probe.close()
    check("新口令可开库（rekey 生效）", n > 0, str(n))

    # ---------------- 汇总 ----------------
    failed = [x for x in RESULTS if not x[1]]
    print(f"\n[smoke] 结果：{len(RESULTS) - len(failed)}/{len(RESULTS)} 通过")
    for label, _, detail in failed:
        print(f"  [FAIL] {label}  {detail}")
    return 0 if not failed else 1


if __name__ == "__main__":
    raise SystemExit(main())
