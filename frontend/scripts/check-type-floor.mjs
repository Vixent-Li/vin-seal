#!/usr/bin/env node
/**
 * 字号地板静态检测（docs/universal-standards.md §2 + §7 分层）：
 * L1 硬地板：任何用户可见文字字号 >= 15px（不可被风格包突破）。
 * L2 风格阶梯：字号必须落在项目 design.pack.json 声明的 type_scale 内（风格包可自定义）。
 * 禁止 transform: scale() 缩小文字规避地板（告警）。
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(APP_ROOT, "src");
const FLOOR = 15;

// 风格包阶梯（L2）：读取项目 design.pack.json；缺省为 mica-geometric 阶梯
let SCALE = [15, 16, 18, 20, 24, 32, 40];
let packId = "default";
try {
  const meta = JSON.parse(readFileSync(path.join(APP_ROOT, "design.pack.json"), "utf-8"));
  packId = typeof meta.id === "string" ? meta.id : packId;
  if (Array.isArray(meta.type_scale) && meta.type_scale.length > 0) {
    SCALE = meta.type_scale.map(Number);
  }
} catch {
  /* 无风格包声明时使用默认阶梯 */
}

const invalidScale = SCALE.filter((value) => !Number.isFinite(value) || value < FLOOR);
if (invalidScale.length) {
  console.error(
    `[check-type-floor][error] 风格包 ${packId} 的 type_scale 含低于 L1 地板(${FLOOR}px) 的字号：${invalidScale.join(", ")}`,
  );
  process.exit(1);
}

const errors = [];
const warnings = [];

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx|css)$/.test(entry)) out.push(full);
  }
  return out;
}

function lineOf(source, index) {
  return source.slice(0, index).split("\n").length;
}

function checkPx(file, source, index, raw, kind) {
  const value = Number(raw);
  const where = `${path.relative(APP_ROOT, file)}:${lineOf(source, index)}`;
  if (value < FLOOR) {
    errors.push(`${where} 字号 ${value}px 低于 L1 地板 ${FLOOR}px（${kind}）`);
  } else if (!SCALE.includes(value)) {
    errors.push(`${where} 字号 ${value}px 不在风格包 ${packId} 阶梯 [${SCALE.join(", ")}]（${kind}）`);
  }
}

for (const file of walk(SRC)) {
  const source = readFileSync(file, "utf-8");

  for (const match of source.matchAll(/text-\[(\d+(?:\.\d+)?)px\]/g)) {
    checkPx(file, source, match.index, match[1], "Tailwind text-[Npx]");
  }
  for (const match of source.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/gi)) {
    checkPx(file, source, match.index, match[1], "CSS font-size");
  }
  for (const match of source.matchAll(/fontSize:\s*["']?(\d+(?:\.\d+)?)px?["']?/g)) {
    checkPx(file, source, match.index, match[1], "内联 fontSize");
  }
  // rem：仅校验地板（1rem 按 16px 计算）
  for (const match of source.matchAll(/(?:text-\[(\d+(?:\.\d+)?)rem\]|font-size:\s*(\d+(?:\.\d+)?)rem)/gi)) {
    const value = Number(match[1] ?? match[2]);
    const px = value * 16;
    if (px < FLOOR) {
      errors.push(
        `${path.relative(APP_ROOT, file)}:${lineOf(source, match.index)} 字号 ${value}rem(≈${px}px) 低于地板`,
      );
    }
  }
  for (const match of source.matchAll(/clamp\(\s*[^)]*\)/g)) {
    for (const px of match[0].matchAll(/(\d+(?:\.\d+)?)px/g)) {
      if (Number(px[1]) < FLOOR) {
        errors.push(
          `${path.relative(APP_ROOT, file)}:${lineOf(source, match.index)} clamp() 内 ${px[1]}px 低于地板`,
        );
      }
    }
  }
  if (/transform:\s*scale\(\s*0?\.\d+/.test(source) || /zoom:\s*0?\.\d+/.test(source)) {
    warnings.push(
      `${path.relative(APP_ROOT, file)} 检出 scale()/zoom 缩放，禁止用于规避字号地板`,
    );
  }
}

// tailwind.config.ts 的字阶定义（tN: ['Xrem'|'Npx']）同样纳入 L2 阶梯与地板校验
try {
  const config = readFileSync(path.join(APP_ROOT, "tailwind.config.ts"), "utf-8");
  for (const match of config.matchAll(/\bt\d+:\s*\[\s*['"]([\d.]+)(rem|px)['"]/g)) {
    const raw = Number(match[1]);
    const px = match[2] === "rem" ? raw * 16 : raw;
    if (px < FLOOR) {
      errors.push(`tailwind.config.ts 字阶定义 ${match[1]}${match[2]}(≈${px}px) 低于 L1 地板 ${FLOOR}px`);
    } else if (!SCALE.includes(px)) {
      errors.push(
        `tailwind.config.ts 字阶定义 ${match[1]}${match[2]}(≈${px}px) 不在风格包 ${packId} 阶梯 [${SCALE.join(", ")}]`,
      );
    }
  }
} catch {
  /* 无 tailwind 配置时跳过 */
}

for (const message of warnings) console.warn(`[check-type-floor][warn] ${message}`);
if (errors.length) {
  for (const message of errors) console.error(`[check-type-floor][error] ${message}`);
  console.error(
    `[check-type-floor] 未通过（${errors.length} 项）｜风格包 ${packId}｜阶梯 ${SCALE.join("/")}px｜L1 地板 ${FLOOR}px`,
  );
  process.exit(1);
}
console.log(`[check-type-floor] 通过（风格包 ${packId}｜阶梯 ${SCALE.join("/")}px｜L1 地板 ${FLOOR}px）`);
