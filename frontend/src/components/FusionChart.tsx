'use client'
/**
 * 融合图表（总览）：年 / 月双层 X 轴 + 多指标可选组合（纯 SVG 手绘，禁图表库）。
 * 指标：合同数量（折线·右轴）、合同金额 / 来款金额 / 欠款金额（分组柱·左轴）。
 * 口径：按合同签订日期（sign_date）归入 YYYY-MM 月份桶。
 */
import { useEffect, useMemo, useRef, useState } from 'react'

import { fmtAmount, type Contract } from '@/lib/api'
import { useT } from '@/lib/i18n'

interface FusionChartProps {
  contracts: Contract[]
}

type MetricKey = 'total' | 'paid' | 'unpaid' | 'count'

const METRICS: { key: MetricKey; labelKey: string; kind: 'amount' | 'count'; swatch: string }[] = [
  { key: 'total', labelKey: 'chart.metric.total', kind: 'amount', swatch: 'm-total' },
  { key: 'paid', labelKey: 'chart.metric.paid', kind: 'amount', swatch: 'm-paid' },
  { key: 'unpaid', labelKey: 'chart.metric.unpaid', kind: 'amount', swatch: 'm-unpaid' },
  { key: 'count', labelKey: 'chart.metric.count', kind: 'count', swatch: 'm-count' },
]

interface Bucket {
  key: string // YYYY-MM
  year: number
  month: number
  count: number
  total: number
  paid: number
  unpaid: number
}

/** 金额缩写：≥ 1 万显示 "12.3万"。 */
function abbrev(value: number): string {
  if (Math.abs(value) >= 10000) return `${(value / 10000).toFixed(1)}万` // i18n-exempt 金额缩写单位（纯数字格式）
  return Math.round(value).toString()
}

function monthKeys(start: Date, end: Date): string[] {
  const keys: string[] = []
  const cur = new Date(start.getFullYear(), start.getMonth(), 1)
  while (cur <= end) {
    keys.push(`${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}`)
    cur.setMonth(cur.getMonth() + 1)
  }
  return keys
}

export default function FusionChart({ contracts }: FusionChartProps) {
  const t = useT()
  const [active, setActive] = useState<MetricKey[]>(['total', 'unpaid'])
  const [hover, setHover] = useState<number | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [stageW, setStageW] = useState(0)

  // 容器实测宽：图表分辨率自适应撑满面板（ResizeObserver）
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = () => setStageW(el.clientWidth)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const buckets = useMemo<Bucket[]>(() => {
    const now = new Date()
    const end = new Date(now.getFullYear(), now.getMonth(), 1)
    let start = new Date(end.getFullYear(), end.getMonth() - 11, 1) // 至少近 12 个自然月
    for (const c of contracts) {
      const key = (c.sign_date || '').slice(0, 7)
      const [y, m] = key.split('-').map(Number)
      if (!y || !m) continue
      const d = new Date(y, m - 1, 1)
      if (d < start) start = d
    }
    const map = new Map<string, Bucket>()
    for (const key of monthKeys(start, end)) {
      const [y, m] = key.split('-').map(Number)
      map.set(key, { key, year: y, month: m, count: 0, total: 0, paid: 0, unpaid: 0 })
    }
    for (const c of contracts) {
      const b = map.get((c.sign_date || '').slice(0, 7))
      if (!b) continue
      b.count += 1
      b.total += c.total_amount
      b.paid += c.paid_amount
      b.unpaid += c.unpaid_amount
    }
    return [...map.values()]
  }, [contracts])

  const toggle = (key: MetricKey) => {
    setActive((prev) => {
      if (prev.includes(key)) {
        return prev.length > 1 ? prev.filter((k) => k !== key) : prev // 至少保留 1 项
      }
      // 金额柱最多 3 项同屏，数量折线独立
      return [...prev, key]
    })
  }

  const amountMetrics = METRICS.filter((m) => m.kind === 'amount' && active.includes(m.key))
  const countActive = active.includes('count')

  const maxAmount = useMemo(
    () =>
      buckets.reduce(
        (max, b) =>
          Math.max(max, ...amountMetrics.map((m) => (m.key === 'count' ? 0 : (b as unknown as Record<string, number>)[m.key]))),
        0,
      ),
    [buckets, amountMetrics],
  )
  const maxCount = useMemo(() => buckets.reduce((max, b) => Math.max(max, b.count), 0), [buckets])

  // ---- SVG 几何（列宽自适应容器宽，撑满面板；月份过多时才横向滚动）----
  const PAD_L = 62
  const PAD_R = 52
  const PLOT_H = 236
  const AXIS_H = 52
  const fitW = stageW > 0 ? stageW : 900
  const COL = Math.max(22, (fitW - PAD_L - PAD_R) / Math.max(1, buckets.length))
  const svgW = Math.max(fitW, PAD_L + buckets.length * COL + PAD_R)
  const svgH = PLOT_H + AXIS_H + 16

  const xCenter = (i: number) => PAD_L + i * COL + COL / 2
  const yAmount = (v: number) => PLOT_H - (maxAmount > 0 ? (v / maxAmount) * (PLOT_H - 12) : 0)
  const yCount = (v: number) => PLOT_H - (maxCount > 0 ? (v / maxCount) * (PLOT_H - 12) : 0)

  const countPoints = buckets.map((b, i) => `${xCenter(i)},${yCount(b.count)}`).join(' ')

  // 年份分组（双层 X 轴）
  const yearGroups: { year: number; from: number; to: number }[] = []
  buckets.forEach((b, i) => {
    const last = yearGroups[yearGroups.length - 1]
    if (last && last.year === b.year) last.to = i
    else yearGroups.push({ year: b.year, from: i, to: i })
  })

  const hovered = hover !== null ? buckets[hover] : null

  return (
    <div className="fusion">
      <div className="fusion__toolbar">
        <span className="fusion__hint">{t('chart.metricsHint')}</span>
        {METRICS.map((m) => (
          <button
            key={m.key}
            type="button"
            className={active.includes(m.key) ? 'fusion-chip fusion-chip--on' : 'fusion-chip'}
            onClick={() => toggle(m.key)}
          >
            <span className={`fusion-dot fusion-dot--${m.swatch}`} /> {t(m.labelKey)}
          </button>
        ))}
        <span className="fusion__hint fusion__hint--right">{t('chart.basisHint')}</span>
      </div>

      <div className="fusion__scroll" ref={scrollRef}>
        <div className="fusion__stage" style={{ width: svgW }}>
          {hovered && (
            <div
              className="fusion-tooltip"
              style={{ left: Math.min(Math.max(xCenter(hover as number) - 90, 4), svgW - 190) }}
            >
              <div className="fusion-tooltip__head mono">
                {t('chart.yearMonth', { year: hovered.year, month: hovered.month })}
              </div>
              {amountMetrics.map((m) => (
                <div key={m.key} className="fusion-tooltip__row">
                  <span className={`fusion-dot fusion-dot--${m.swatch}`} />
                  {t(m.labelKey)}
                  <span className="mono">{fmtAmount((hovered as unknown as Record<string, number>)[m.key])} {t('unit.yuan')}</span>
                </div>
              ))}
              {countActive && (
                <div className="fusion-tooltip__row">
                  <span className="fusion-dot fusion-dot--m-count" />
                  {t('chart.metric.count')}
                  <span className="mono">{hovered.count} {t('unit.count')}</span>
                </div>
              )}
            </div>
          )}

          <svg width={svgW} height={svgH} role="img" aria-label={t('chart.ariaLabel')}>
            {/* 水平参考线 + 左轴（元） */}
            {[0, 0.25, 0.5, 0.75, 1].map((r) => (
              <g key={`g-${r}`}>
                <line
                  x1={PAD_L}
                  x2={svgW - PAD_R}
                  y1={PLOT_H - r * (PLOT_H - 12)}
                  y2={PLOT_H - r * (PLOT_H - 12)}
                  className="fusion-grid"
                />
                <text x={PAD_L - 8} y={PLOT_H - r * (PLOT_H - 12) + 5} className="fusion-axis mono" textAnchor="end">
                  {abbrev(maxAmount * r)}
                </text>
              </g>
            ))}
            {/* 右轴（份） */}
            {countActive &&
              [0, 0.5, 1].map((r) => (
                <text
                  key={`r-${r}`}
                  x={svgW - PAD_R + 8}
                  y={PLOT_H - r * (PLOT_H - 12) + 5}
                  className="fusion-axis mono"
                  textAnchor="start"
                >
                  {Math.round(maxCount * r)}
                </text>
              ))}

            {/* 月份列 */}
            {buckets.map((b, i) => {
              const k = amountMetrics.length || 1
              const groupW = COL * 0.66
              const barW = Math.max(4, (groupW - (k - 1) * 3) / k)
              return (
                <g key={b.key}>
                  {/* 列命中区 */}
                  <rect
                    x={PAD_L + i * COL}
                    y={0}
                    width={COL}
                    height={PLOT_H}
                    className={hover === i ? 'fusion-hit fusion-hit--on' : 'fusion-hit'}
                    onMouseEnter={() => setHover(i)}
                    onMouseLeave={() => setHover(null)}
                  />
                  {amountMetrics.map((m, j) => {
                    const v = (b as unknown as Record<string, number>)[m.key]
                    const y = yAmount(v)
                    return (
                      <rect
                        key={m.key}
                        x={xCenter(i) - groupW / 2 + j * (barW + 3)}
                        y={y}
                        width={barW}
                        height={Math.max(v > 0 ? 2 : 0, PLOT_H - y)}
                        rx={2}
                        className={`fusion-bar fusion-bar--${m.swatch}${hover === i ? ' fusion-bar--on' : ''}`}
                      >
                        <title>{t('chart.barTitle', { month: b.key, metric: t(m.labelKey), value: fmtAmount(v) })}</title>
                      </rect>
                    )
                  })}

                  {/* 月份刻度 */}
                  <text x={xCenter(i)} y={PLOT_H + 20} className="fusion-axis mono" textAnchor="middle">
                    {b.month}
                  </text>
                </g>
              )
            })}

            {/* 合同数量折线（右轴） */}
            {countActive && (
              <g>
                <polyline points={countPoints} className="fusion-line" />
                {buckets.map((b, i) => (
                  <circle key={b.key} cx={xCenter(i)} cy={yCount(b.count)} r={3.5} className="fusion-line-dot">
                    <title>{t('chart.dotTitle', { month: b.key, count: b.count })}</title>
                  </circle>
                ))}
              </g>
            )}

            {/* 年份分组标签（双层 X 轴） */}
            {yearGroups.map((g) => (
              <g key={g.year}>
                <line
                  x1={PAD_L + g.from * COL}
                  x2={PAD_L + (g.to + 1) * COL}
                  y1={PLOT_H + 30}
                  y2={PLOT_H + 30}
                  className="fusion-year-line"
                />
                <text
                  x={PAD_L + ((g.from + g.to + 1) / 2) * COL}
                  y={PLOT_H + 48}
                  className="fusion-year"
                  textAnchor="middle"
                >
                  {t('chart.year', { year: g.year })}
                </text>
              </g>
            ))}
          </svg>
        </div>
      </div>
    </div>
  )
}
