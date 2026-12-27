#!/usr/bin/env node
/**
 * 设计令牌合规检测（AGENTS.md §5A / docs/universal-standards.md）：
 * 严禁硬编码颜色——所有着色必须使用主题 token（bg-canvas/panel/ink/accent/ok/warn/stop/error 等），
 * 以保证明暗双态自动跟随。仅检查 Tailwind 着色工具类；阴影与展示数据（如色值文档）不在此列。
 * 单行 `// tokens-exempt` 可豁免该行。
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(APP_ROOT, "src");

const errors = [];

// Tailwind 调色板命名色（不随主题翻转，禁止使用）；token 名见 globals.css @theme
const PALETTE =
  "(?:white|black|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)(?:-\\d{2,3})?";

const COLOR_UTIL = "(?:bg|text|border|fill|stroke|ring|outline|divide|from|via|to)";
const LITERAL = new RegExp(
  `\\b${COLOR_UTIL}-(?:${PALETTE}|\\[[^\\]]*(?:#|rgb|hsl)[^\\]]*\\])`,
  "g",
);

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) out.push(...walk(full));
    else if (/\.tsx$/.test(entry)) out.push(full);
  }
  return out;
}

for (const file of walk(SRC)) {
  const source = readFileSync(file, "utf-8");
  source.split("\n").forEach((line, index) => {
    if (line.includes("tokens-exempt")) return;
    for (const match of line.matchAll(LITERAL)) {
      errors.push(
        `${path.relative(APP_ROOT, file)}:${index + 1} 硬编码颜色 ${match[0]}（应使用主题 token，或标记 // tokens-exempt）`,
      );
    }
  });
}

if (errors.length) {
  for (const message of errors) console.error(`[check-tokens][error] ${message}`);
  console.error(`[check-tokens] 未通过（${errors.length} 项）：着色必须使用主题 token，明暗双态才可自动跟随`);
  process.exit(1);
}
console.log("[check-tokens] 通过（着色全部使用主题 token）");
