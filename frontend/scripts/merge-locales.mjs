#!/usr/bin/env node
/**
 * 词库碎片合并：src/locales/frag-*.json → zh-CN.json / en-US.json
 * - 碎片格式：{"key": {"zh": "...", "en": "..."}}
 * - 同键不同值视为冲突（报错退出），同键同值自动去重
 * - 品牌纠偏：Contractor/契行 → VIN-Seal/微章；开发者 Vincent → Vixent（docs/about-template.md）
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const LOCALES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "locales");

const BRAND_FIX = [
  [/Contractor（契行）/g, "微章 VIN-Seal"],
  [/Contractor/g, "VIN-Seal"],
  [/契行/g, "微章"],
  [/\bVincent\b/g, "Vixent"],
];

const merged = new Map();
const errors = [];

for (const name of readdirSync(LOCALES).filter((f) => f.startsWith("frag-") && f.endsWith(".json"))) {
  const frag = JSON.parse(readFileSync(path.join(LOCALES, name), "utf-8"));
  for (const [key, value] of Object.entries(frag)) {
    const fixed = { zh: String(value.zh), en: String(value.en) };
    for (const [re, to] of BRAND_FIX) {
      fixed.zh = fixed.zh.replace(re, to);
      fixed.en = fixed.en.replace(re, to);
    }
    const prev = merged.get(key);
    if (prev && (prev.zh !== fixed.zh || prev.en !== fixed.en)) {
      errors.push(`键冲突 ${key}（${name}）：\n  已有 zh=${prev.zh}\n  新值 zh=${fixed.zh}`);
      continue;
    }
    if (!fixed.zh.trim() || !fixed.en.trim()) {
      errors.push(`键值为空 ${key}（${name}）`);
      continue;
    }
    merged.set(key, fixed);
  }
}

if (errors.length) {
  for (const e of errors) console.error(`[merge-locales][error] ${e}`);
  process.exit(1);
}

const keys = [...merged.keys()].sort();
const zh = {};
const en = {};
for (const key of keys) {
  zh[key] = merged.get(key).zh;
  en[key] = merged.get(key).en;
}
writeFileSync(path.join(LOCALES, "zh-CN.json"), JSON.stringify(zh, null, 2) + "\n", "utf-8");
writeFileSync(path.join(LOCALES, "en-US.json"), JSON.stringify(en, null, 2) + "\n", "utf-8");
console.log(`[merge-locales] 合并完成：${keys.length} 键（zh/en 键集一致）`);
