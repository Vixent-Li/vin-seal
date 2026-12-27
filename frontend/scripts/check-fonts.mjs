#!/usr/bin/env node
/**
 * 校验本项目核心字库完整性（项目自包含，子项目随模板分发同款脚本）。
 * 规则见 docs/universal-standards.md §1：清单 + SHA256 + 零外链。
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FONTS_DIR = path.join(APP_ROOT, "public", "fonts");
const MANIFEST = path.join(FONTS_DIR, "fonts.manifest.json");
const CSS_FILE = path.join(FONTS_DIR, "fonts.css");

const errors = [];
const warnings = [];

function fail(message) {
  errors.push(message);
}

if (!existsSync(MANIFEST)) {
  fail(`缺少字体清单：${path.relative(APP_ROOT, MANIFEST)}`);
} else {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(MANIFEST, "utf-8"));
  } catch (error) {
    fail(`fonts.manifest.json 解析失败：${error.message}`);
    manifest = null;
  }

  if (manifest) {
    if (manifest.status !== "built") {
      fail(`fonts.manifest.json status=${manifest.status}（应为 built），请先执行 shared-fonts/build-fonts.ps1`);
    }
    const slices = Array.isArray(manifest.slices) ? manifest.slices : [];
    if (!slices.length) {
      fail("fonts.manifest.json 未包含任何切片");
    }
    let totalBytes = 0;
    for (const slice of slices) {
      const target = path.join(FONTS_DIR, slice.file);
      if (!existsSync(target)) {
        fail(`切片缺失：${slice.file}`);
        continue;
      }
      const buffer = readFileSync(target);
      totalBytes += buffer.length;
      const digest = createHash("sha256").update(buffer).digest("hex");
      if (digest !== slice.sha256) {
        fail(`切片哈希不匹配：${slice.file}`);
      }
    }
    if (manifest.totals && manifest.totals.bytes && totalBytes !== manifest.totals.bytes) {
      warnings.push(`切片总字节 ${totalBytes} 与清单 ${manifest.totals.bytes} 不一致`);
    }
    console.log(
      `[check-fonts] 清单校验：${slices.length} 片 / ${(totalBytes / 1024 / 1024).toFixed(2)} MB`,
    );
  }
}

if (!existsSync(CSS_FILE)) {
  fail(`缺少字体样式表：${path.relative(APP_ROOT, CSS_FILE)}`);
} else {
  const css = readFileSync(CSS_FILE, "utf-8");
  if (!css.includes("@font-face")) {
    fail("fonts.css 未包含 @font-face 声明");
  }
  const external = css.match(/https?:\/\/[^\s)'"]+/g) ?? [];
  if (external.length) {
    fail(`fonts.css 含运行时外链（违反离线红线）：${external.slice(0, 3).join(", ")}`);
  }
  const faces = css.match(/@font-face\s*\{/g)?.length ?? 0;
  console.log(`[check-fonts] fonts.css：${faces} 个 @font-face，零外链`);
}

if (warnings.length) {
  for (const message of warnings) console.warn(`[check-fonts][warn] ${message}`);
}
if (errors.length) {
  for (const message of errors) console.error(`[check-fonts][error] ${message}`);
  console.error(`[check-fonts] 未通过（${errors.length} 项）`);
  process.exit(1);
}
console.log("[check-fonts] 通过");
