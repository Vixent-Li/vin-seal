'use client'

/**
 * VIN-Seal 品牌 Logo（wordmark B 基线杠 + 图形标 1 渐变字标砖）
 * 选型定稿 2026-12-28（/brand 候选页用户裁定），规范 docs/brand-guidelines.md。
 * 字形轮廓：思源宋体 Noto Serif SC 500/700 矢量化（brand-paths.ts，build-logos.py 生成），
 * 按自然字宽排布；fill=currentColor 明暗自适应，基线杠走品牌渐变。
 */
import type { CSSProperties } from 'react'

import { BRAND_PATHS } from '@/lib/brand-paths'

const BRAND = BRAND_PATHS.seal

export type LogoSize = 'sm' | 'md' | 'lg'

const SCALE: Record<LogoSize, { mark: number; wordHeight: number; gapPx: number; wordShiftPx: number }> = {
  sm: { mark: 22, wordHeight: 17, gapPx: 8, wordShiftPx: 2 },
  md: { mark: 30, wordHeight: 23, gapPx: 11, wordShiftPx: 3 },
  lg: { mark: 44, wordHeight: 34, gapPx: 15, wordShiftPx: 5 },
}

/** 图形标：渐变字标砖（squircle + 反白首字母 S） */
export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox={BRAND.icon.viewBox} aria-hidden>
      <defs>
        <linearGradient id="vin-seal-ic" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor={BRAND.gradFrom} />
          <stop offset="1" stopColor={BRAND.gradTo} />
        </linearGradient>
      </defs>
      <path d={BRAND.icon.tile} fill="url(#vin-seal-ic)" />
      <g fill="#ffffff" fillOpacity="0.96" dangerouslySetInnerHTML={{ __html: BRAND.icon.letter }} />
    </svg>
  )
}

/** wordmark：VIN- 常规 + SEAL 粗体（矢量轮廓）+ 品牌渐变基线杠 */
export function BrandWordmark({ height = 23, className = '' }: { height?: number; className?: string }) {
  const vb = BRAND.wordmark.viewBox.split(' ').map(Number)
  const width = (vb[2] / vb[3]) * height
  return (
    <svg
      width={width}
      height={height}
      viewBox={BRAND.wordmark.viewBox}
      role="img"
      aria-label="VIN-SEAL"
      className={`select-none ${className}`}
    >
      <defs>
        <linearGradient id="vin-seal-wm" x1="0" y1="0" x2="1" y2="0">
          <stop stopColor={BRAND.gradFrom} />
          <stop offset="1" stopColor={BRAND.gradTo} />
        </linearGradient>
      </defs>
      <g fill="currentColor" dangerouslySetInnerHTML={{ __html: BRAND.wordmark.glyphs }} />
      <rect
        x={BRAND.wordmark.bar.x}
        y={BRAND.wordmark.bar.y}
        width={BRAND.wordmark.bar.w}
        height={BRAND.wordmark.bar.h}
        fill="url(#vin-seal-wm)"
      />
    </svg>
  )
}

export interface LogoProps {
  size?: LogoSize
  /** 收起态：只显示形标（无字标） */
  markOnly?: boolean
  className?: string
  style?: CSSProperties
}

export default function Logo({ size = 'md', markOnly = false, className = '', style }: LogoProps) {
  const s = SCALE[size]
  return (
    <span
      aria-label="VIN-Seal"
      className={className}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: s.gapPx,
        userSelect: 'none',
        // 字标 fill=currentColor：显式给主题墨色（按钮内不继承 UA 默认黑，明暗双态自适应）
        color: 'var(--text-primary)',
        ...style,
      }}
    >
      <BrandMark size={s.mark} />
      {!markOnly && (
        <span style={{ display: 'inline-flex', transform: `translateY(${s.wordShiftPx}px)` }}>
          <BrandWordmark height={s.wordHeight} />
        </span>
      )}
    </span>
  )
}
