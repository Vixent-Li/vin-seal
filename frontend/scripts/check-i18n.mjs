#!/usr/bin/env node
/**
 * i18n 校验（docs/universal-standards.md §3）：
 * 1. zh-CN.json 与 en-US.json 键集必须完全一致、无空值；
 * 2. 源码禁止硬编码中文（注释与 console.* 除外；单行 `// i18n-exempt` 可豁免）。
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(APP_ROOT, "src");
const LOCALES = path.join(SRC, "locales");
const FILES = ["zh-CN.json", "en-US.json"];

const errors = [];

const dicts = {};
for (const name of FILES) {
  try {
    dicts[name] = JSON.parse(readFileSync(path.join(LOCALES, name), "utf-8"));
  } catch (error) {
    errors.push(`${name} 解析失败：${error.message}`);
    dicts[name] = {};
  }
}

// 1. 键集一致性 + 非空
const keySets = FILES.map((name) => new Set(Object.keys(dicts[name] ?? {})));
const [zhKeys, enKeys] = keySets;
for (const key of zhKeys) {
  if (!enKeys.has(key)) errors.push(`en-US.json 缺少键：${key}`);
  if (!String(dicts["zh-CN.json"][key] ?? "").trim()) errors.push(`zh-CN.json 键值为空：${key}`);
}
for (const key of enKeys) {
  if (!zhKeys.has(key)) errors.push(`zh-CN.json 缺少键：${key}`);
  if (!String(dicts["en-US.json"][key] ?? "").trim()) errors.push(`en-US.json 键值为空：${key}`);
}
console.log(`[check-i18n] 键集：zh-CN ${zhKeys.size} / en-US ${enKeys.size}`);

// 2. 硬编码中文检测
function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (full === LOCALES) continue;
      out.push(...walk(full));
    } else if (/\.(ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

const CJK = /[\u4e00-\u9fff\u3400-\u4dbf\u3000-\u303f\uff01-\uff5e]/;
for (const file of walk(SRC)) {
  const source = readFileSync(file, "utf-8");
  // 块注释先整体抹平（保留换行以维持行号），再逐行去行注释与 console.* 调用
  const flattened = source.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " "));
  const lines = flattened.split("\n").map((line) => line.replace(/\r$/, "")); // 容忍 CRLF（`.` 不匹配 \r，否则注释剥离失效）
  lines.forEach((line, index) => {
    if (line.includes("i18n-exempt")) return;
    const cleaned = line
      .replace(/\/\/.*$/g, "")
      .replace(/console\.(log|warn|error|info|debug)\(.*$/g, "");
    if (CJK.test(cleaned)) {
      errors.push(
        `${path.relative(APP_ROOT, file)}:${index + 1} 硬编码中文（应使用 t()/translate()，或标记 // i18n-exempt）`,
      );
    }
  });
}

if (errors.length) {
  for (const message of errors) console.error(`[check-i18n][error] ${message}`);
  console.error(`[check-i18n] 未通过（${errors.length} 项）`);
  process.exit(1);
}
console.log("[check-i18n] 通过");
