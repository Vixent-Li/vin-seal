'use client'
/**
 * 总览仪表台：欠款排行（卡片）→ 核心统计 8 卡 → 融合图表（年/月·多指标）。
 * 自取数据：active 合同全集 + 回收站计数，纯前端聚合统计口径。
 * 视觉全部走 theme.css 设计令牌，双主题（古典纸色 / 黑胶书房）自动生效。
 * 红线：禁运行时 CDN、禁图表库（纯 SVG 手绘）、禁 window.alert/confirm。
 */
import { useEffect, useMemo, useState } from 'react'
import {
  BadgeCheck,
  CircleCheck,
  Clock,
  FileText,
  Receipt,
  Trash2,
  TriangleAlert,
  Wallet,
} from 'lucide-react'
import { api, fmtAmount, type Contract, type RecycleBin } from '@/lib/api'
import { translate, useT } from '@/lib/i18n'
import FusionChart from '@/components/FusionChart'
import '@/styles/dashboard.css'

type StatIcon = typeof FileText

interface DashboardPageProps {
  onOpenContract: (id: number) => void
  onGotoContracts: () => void
}

/** 本地时区 YYYY-MM-DD。 */
function todayISO(): string {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

/** 金额缩写：≥ 1 万显示 "12.3万"，否则原值取整。 */
function abbrevAmount(value: number): string {
  if (value >= 10000) return `${(value / 10000).toFixed(1)}万` // i18n-exempt 金额缩写单位（纯数字格式）
  return Math.round(value).toString()
}

const DEBT_CARD_LIMIT = 6

export default function DashboardPage({ onOpenContract, onGotoContracts }: DashboardPageProps) {
  const t = useT()
  const [contracts, setContracts] = useState<Contract[] | null>(null)
  const [recycle, setRecycle] = useState<RecycleBin | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([api.listContracts('', 'active'), api.getRecycleBin()])
      .then(([list, bin]) => {
        if (cancelled) return
        setContracts(list.items)
        setRecycle(bin)
      })
      .catch((e: unknown) => {
        if (cancelled) return
        setError(e instanceof Error ? e.message : translate('dashboard.unknownError'))
      })
    return () => {
      cancelled = true
    }
  }, [])

  const stats = useMemo(() => {
    const list = contracts ?? []
    let totalAmount = 0
    let paidAmount = 0
    let unpaidAmount = 0
    let settled = 0
    let unsettled = 0
    let invoiced = 0
    let notInvoiced = 0
    for (const c of list) {
      totalAmount += c.total_amount
      paidAmount += c.paid_amount
      unpaidAmount += c.unpaid_amount
      if (c.unpaid_amount > 0) unsettled++
      else settled++
      if (c.is_invoiced) invoiced++
      else notInvoiced++
    }
    return {
      count: list.length,
      totalAmount,
      paidAmount,
      unpaidAmount,
      settled,
      unsettled,
      invoiced,
      notInvoiced,
    }
  }, [contracts])

  /** 欠款排行：unpaid>0 按欠款降序（合同号取我方合同号，卡片化）。 */
  const debtList = useMemo(() => {
    return (contracts ?? [])
      .filter((c) => c.unpaid_amount > 0)
      .sort((a, b) => b.unpaid_amount - a.unpaid_amount)
  }, [contracts])

  if (error !== null) {
    return (
      <div className="dash-page">
        <div className="empty-hint">{t('dashboard.loadFailed', { error })}</div>
      </div>
    )
  }

  if (contracts === null || recycle === null) {
    return (
      <div className="dash-page">
        <div className="empty-hint">{t('dashboard.loading')}</div>
      </div>
    )
  }

  const recycleTotal = recycle.total + recycle.contract_total

  const cards: Array<{
    key: string
    icon: StatIcon
    label: string
    value: string
    unit: string
    warn?: boolean
  }> = [
    { key: 'count', icon: FileText, label: t('dashboard.stat.count'), value: String(stats.count), unit: t('unit.count') },
    {
      key: 'total',
      icon: Wallet,
      label: t('dashboard.stat.total'),
      value: fmtAmount(stats.totalAmount),
      unit: t('unit.yuan'),
    },
    {
      key: 'paid',
      icon: CircleCheck,
      label: t('dashboard.stat.paid'),
      value: fmtAmount(stats.paidAmount),
      unit: t('unit.yuan'),
    },
    {
      key: 'unpaid',
      icon: TriangleAlert,
      label: t('dashboard.stat.unpaid'),
      value: fmtAmount(stats.unpaidAmount),
      unit: t('unit.yuan'),
      warn: stats.unpaidAmount > 0,
    },
    {
      key: 'settled',
      icon: BadgeCheck,
      label: t('dashboard.stat.settled'),
      value: String(stats.settled),
      unit: t('unit.count'),
    },
    {
      key: 'unsettled',
      icon: Clock,
      label: t('dashboard.stat.unsettled'),
      value: String(stats.unsettled),
      unit: t('unit.count'),
    },
    {
      key: 'invoice',
      icon: Receipt,
      label: t('dashboard.stat.invoice'),
      value: `${stats.invoiced} / ${stats.notInvoiced}`,
      unit: t('unit.count'),
    },
    {
      key: 'recycle',
      icon: Trash2,
      label: t('dashboard.stat.recycle'),
      value: String(recycleTotal),
      unit: t('unit.item'),
    },
  ]

  return (
    <div className="dash-page">
      <header className="dash-head">
        <h1 className="dash-head__title">{t('dashboard.title')}</h1>
        <p className="dash-head__sub">
          {t('dashboard.subtitlePre')} <span className="mono">{todayISO()}</span> {t('dashboard.subtitlePost')}
        </p>
      </header>

      <section className="dash-panel dash-panel--debt" aria-label={t('dashboard.debtRank')}>
        <h2 className="dash-panel__title">
          <TriangleAlert size={20} /> {t('dashboard.debtRank')}
          {debtList.length > 0 && (
            <span className="dash-panel__count mono">{t('dashboard.debtPending', { amount: abbrevAmount(stats.unpaidAmount) })}</span>
          )}
        </h2>
        {debtList.length === 0 ? (
          <div className="dash-empty">{t('dashboard.debtEmpty')}</div>
        ) : (
          <>
            <div className="debt-grid">
              {debtList.slice(0, DEBT_CARD_LIMIT).map((c, idx) => (
                <div
                  key={c.id}
                  className={`card debt-card${idx === 0 ? ' debt-card--top' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => onOpenContract(c.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') onOpenContract(c.id)
                  }}
                  title={t('dashboard.debtCardTip')}
                >
                  <div className="debt-card__head">
                    <span className="debt-card__rank mono">{idx + 1}</span>
                    <span className="debt-card__no mono">{c.our_contract_no}</span>
                  </div>
                  <div className="debt-card__name">{c.contract_name}</div>
                  <div className="debt-card__party">{c.counterparty_name}</div>
                  <div className="debt-card__amount">
                    <span className="debt-card__amount-label">{t('field.unpaidAmount')}</span>
                    <span className="debt-card__amount-value mono">{fmtAmount(c.unpaid_amount)}</span>
                    <span className="debt-card__amount-unit">{t('unit.yuan')}</span>
                  </div>
                  <div className="debt-card__stats">
                    <div className="debt-card__stat">
                      <span className="debt-card__stat-label">{t('field.signDate')}</span>
                      <span className="debt-card__stat-value mono">{c.sign_date}</span>
                    </div>
                    <div className="debt-card__stat">
                      <span className="debt-card__stat-label">{t('field.totalShort')}</span>
                      <span className="debt-card__stat-value mono" title={`${fmtAmount(c.total_amount)} ${t('unit.yuan')}`}>{abbrevAmount(c.total_amount)}</span>
                    </div>
                    <div className="debt-card__stat">
                      <span className="debt-card__stat-label">{t('field.paidShort')}</span>
                      <span className="debt-card__stat-value mono" title={`${fmtAmount(c.paid_amount)} ${t('unit.yuan')}`}>{abbrevAmount(c.paid_amount)}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {debtList.length > DEBT_CARD_LIMIT && (
              <button type="button" className="debt-more" onClick={onGotoContracts}>
                {t('dashboard.debtMore', { count: debtList.length - DEBT_CARD_LIMIT })}
              </button>
            )}
          </>
        )}
      </section>

      <section className="dash-grid" aria-label={t('dashboard.coreStats')}>
        {cards.map((card) => {
          const Icon = card.icon
          return (
            <div key={card.key} className={card.warn ? 'dash-card dash-card--warn' : 'dash-card'}>
              <div className="dash-card__icon">
                <Icon size={24} />
              </div>
              <div className="dash-card__label">{card.label}</div>
              <div className="dash-card__value">
                {card.value}
                <span className="dash-card__unit">{card.unit}</span>
              </div>
            </div>
          )
        })}
      </section>

      <section className="dash-panel" aria-label={t('dashboard.chartAria')}>
        <h2 className="dash-panel__title">{t('dashboard.chartTitle')}</h2>
        <FusionChart contracts={contracts} />
      </section>
    </div>
  )
}
