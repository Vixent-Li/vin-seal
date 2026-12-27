'use client'

/**
 * 家族界面骨架左侧栏（universal-standards.md §8.2 二版 + 2026-12-28 用户七条修订）：
 * ① 品牌区 ② 明暗/中英（均为二选分段钮；收起态为单钮循环切换）
 * ③ 时间栏（时分秒大字 + 年月日 + 精简常用时区下拉，时区持久化）
 * ④ 功能块（主操作 + 视图导航） ⑤ 分割线 + 实况信息栏（数据库/API 状态灯 + 版本/版权）
 * 侧栏可拖拽调宽（上限 360px），拖到头自动收起；收起态图标化 + hover 悬浮标题（延迟浮现）。
 */
import { useEffect, useRef, useState } from 'react'
import {
  ChevronsLeft,
  ChevronsRight,
  FileText,
  LayoutDashboard,
  Moon,
  Plus,
  Settings,
  Sun,
  Trash2,
} from 'lucide-react'

import Logo from '@/components/Logo'
import { LANG_LABELS, useI18n, useT, type Lang } from '@/lib/i18n'
import type { Page } from '@/lib/nav'

interface AppSidebarProps {
  page: Page
  theme: 'light' | 'dark'
  lang: Lang
  timezone: string
  collapsed: boolean
  recycleCount: number
  onPageChange: (page: Page) => void
  onNewContract: () => void
  onToggleTheme: () => void
  onToggleLang: () => void
  onTimezoneChange: (tz: string) => void
  onCollapsedChange: (collapsed: boolean) => void
}

/** 固定宽度（2026-12-28 用户裁定：砍掉拖拽调宽，固定宽度 + 收起，不搞花活） */
export const SIDEBAR_WIDTH = 280
export const SIDEBAR_WIDTH_COLLAPSED = 68

const PAGES: { key: Page; labelKey: string; icon: typeof FileText }[] = [
  { key: 'overview', labelKey: 'topbar.overview', icon: LayoutDashboard },
  { key: 'contracts', labelKey: 'topbar.contracts', icon: FileText },
  { key: 'recycle', labelKey: 'topbar.recycle', icon: Trash2 },
  { key: 'settings', labelKey: 'topbar.settings', icon: Settings },
]

/** 精简常用时区（经典几个，避免海量列表无从选择） */
const COMMON_ZONES = [
  'Asia/Shanghai',
  'Asia/Hong_Kong',
  'Asia/Taipei',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Singapore',
  'Asia/Kolkata',
  'Europe/London',
  'Europe/Paris',
  'Europe/Moscow',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Australia/Sydney',
  'UTC',
]

export const SIDEBAR_MIN = 200
export const SIDEBAR_MAX = 360

/** 自绘时区下拉（宣纸风，替代原生 select；点击外部/Esc 关闭） */
function TimezoneSelect(props: { value: string; options: string[]; onChange: (tz: string) => void; ariaLabel: string }) {
  const [open, setOpen] = useState(false)
  const boxRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="tz-select" ref={boxRef}>
      <button
        type="button"
        className={open ? 'tz-select__btn tz-select__btn--open' : 'tz-select__btn'}
        aria-label={props.ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="mono">{props.value}</span>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
          <path d="M2 4l4 4 4-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <ul className="tz-select__menu" role="listbox" aria-label={props.ariaLabel}>
          {props.options.map((tz) => (
            <li
              key={tz}
              role="option"
              aria-selected={tz === props.value}
              className={tz === props.value ? 'tz-select__item tz-select__item--active' : 'tz-select__item'}
              onClick={() => {
                props.onChange(tz)
                setOpen(false)
              }}
            >
              {tz}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** ③ 时间栏：时分秒大字 + 年月日 + 常用时区下拉 */
function TimeStrip(props: { timezone: string; onTimezoneChange: (tz: string) => void }) {
  const t = useT()
  const { lang } = useI18n()
  const [now, setNow] = useState<Date | null>(null)

  useEffect(() => {
    const tick = () => setNow(new Date())
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [])

  const zones = COMMON_ZONES.includes(props.timezone) ? COMMON_ZONES : [props.timezone, ...COMMON_ZONES]
  const loc = lang === 'zh-CN' ? 'zh-CN' : 'en-US'
  const fmtDate = (d: Date) => {
    try {
      return new Intl.DateTimeFormat(loc, { timeZone: props.timezone, year: 'numeric', month: 'long', day: 'numeric' }).format(d)
    } catch {
      return d.toLocaleDateString(loc)
    }
  }
  const fmtTime = (d: Date) => {
    try {
      return new Intl.DateTimeFormat(loc, { timeZone: props.timezone, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(d)
    } catch {
      return d.toLocaleTimeString(loc)
    }
  }

  return (
    <div className="time-strip">
      <div className="time-strip__time">{now ? fmtTime(now) : '--:--:--'}</div>
      <div className="time-strip__date">{now ? fmtDate(now) : ''}</div>
      <TimezoneSelect
        value={props.timezone}
        options={zones}
        onChange={props.onTimezoneChange}
        ariaLabel={t('sidebar.timezone')}
      />
    </div>
  )
}

/** ⑤ 实况信息栏：数据库/API 状态灯（真实探测）+ 版本 / 加密 / 版权（取自 /api/system/info） */
function SystemBlock(props: { collapsed: boolean }) {
  const t = useT()
  const [state, setState] = useState<{ db: boolean | null; api: boolean | null }>({ db: null, api: null })
  const [info, setInfo] = useState<{ version: string; cipher: string } | null>(null)

  useEffect(() => {
    let alive = true
    const probe = async () => {
      const hit = async (url: string) => {
        try {
          const resp = await fetch(url)
          return resp.ok
        } catch {
          return false
        }
      }
      const [api, db] = await Promise.all([hit('/api/health'), hit('/api/system/preferences')])
      if (alive) setState({ api, db })
      try {
        const resp = await fetch('/api/system/info')
        if (resp.ok && alive) {
          const data = (await resp.json()) as { version?: string; cipher?: string }
          setInfo({ version: data.version ?? '—', cipher: data.cipher ?? '—' })
        }
      } catch {
        // 后端不可达时保留上次信息
      }
    }
    void probe()
    const timer = setInterval(() => void probe(), 10000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])

  const lamp = (ok: boolean | null) => (ok === null ? 'status-lamp status-lamp--pending' : ok ? 'status-lamp status-lamp--ok' : 'status-lamp status-lamp--err')

  return (
    <div className="system-block">
      <div className="system-block__row" data-tip={state.db ? t('sidebar.dbOk') : t('sidebar.dbErr')}>
        <span className={lamp(state.db)} aria-hidden />
        {!props.collapsed && <span>{t('sidebar.db')}</span>}
      </div>
      <div className="system-block__row" data-tip={state.api ? t('sidebar.apiOk') : t('sidebar.apiErr')}>
        <span className={lamp(state.api)} aria-hidden />
        {!props.collapsed && <span>API</span>}
      </div>
      {!props.collapsed && (
        <>
          <div className="system-block__meta mono">{t('sidebar.version', { version: info?.version ?? '—' })}</div>
          <div className="system-block__meta mono">{info?.cipher ?? '—'}</div>
          <div className="system-block__meta">© 2026 Vixent</div>
        </>
      )}
    </div>
  )
}

export default function AppSidebar(props: AppSidebarProps) {
  const t = useT()

  return (
    <aside
      className={props.collapsed ? 'app-sidebar app-sidebar--collapsed' : 'app-sidebar'}
      style={{ width: props.collapsed ? SIDEBAR_WIDTH_COLLAPSED : SIDEBAR_WIDTH }}
    >
      {/* ① 品牌区：点击回总览；收起态只显图形标 + 展开钮 */}
      <div className="app-sidebar__brand">
        <button type="button" className="app-sidebar__logo" onClick={() => props.onPageChange('overview')} aria-label="VIN-Seal">
          <Logo size={props.collapsed ? 'md' : 'lg'} markOnly={props.collapsed} />
        </button>
        <button
          type="button"
          className="app-sidebar__collapse"
          data-tip={props.collapsed ? t('sidebar.expand') : t('sidebar.collapse')}
          onClick={() => props.onCollapsedChange(!props.collapsed)}
        >
          {props.collapsed ? <ChevronsRight size={18} /> : <ChevronsLeft size={18} />}
        </button>
      </div>

      {/* ② 明暗 / 中英（二选分段钮；收起态单钮循环） */}
      <div className="app-sidebar__appearance">
        {props.collapsed ? (
          <>
            <button type="button" className="seg-btn" data-tip={t('sidebar.toggleTheme')} onClick={props.onToggleTheme}>
              {props.theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
            </button>
            <button type="button" className="seg-btn" data-tip={t('sidebar.toggleLang')} onClick={props.onToggleLang}>
              {LANG_LABELS[props.lang]}
            </button>
          </>
        ) : (
          <>
            <div className="seg-group" role="group" aria-label={t('sidebar.toggleTheme')}>
              <button
                type="button"
                className={props.theme === 'light' ? 'seg-btn seg-btn--active' : 'seg-btn'}
                onClick={() => props.theme !== 'light' && props.onToggleTheme()}
              >
                {t('sidebar.themeDay')}
              </button>
              <button
                type="button"
                className={props.theme === 'dark' ? 'seg-btn seg-btn--active' : 'seg-btn'}
                onClick={() => props.theme !== 'dark' && props.onToggleTheme()}
              >
                {t('sidebar.themeNight')}
              </button>
            </div>
            <div className="seg-group" role="group" aria-label="Language">
              {(['zh-CN', 'en-US'] as Lang[]).map((item) => (
                <button
                  key={item}
                  type="button"
                  className={props.lang === item ? 'seg-btn seg-btn--active' : 'seg-btn'}
                  onClick={() => props.lang !== item && props.onToggleLang()}
                >
                  {LANG_LABELS[item]}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {/* ③ 时间栏（收起态隐藏，悬浮图形标可看时间） */}
      {props.collapsed ? (
        <button type="button" className="seg-btn seg-btn--wide" data-tip={t('sidebar.clock')}>
          <span className="mono">⏱</span>
        </button>
      ) : (
        <TimeStrip timezone={props.timezone} onTimezoneChange={props.onTimezoneChange} />
      )}

      {/* ④ 功能块 */}
      <nav className="app-sidebar__nav">
        <button
          className={props.collapsed ? 'btn btn-primary btn-hero app-sidebar__hero' : 'btn btn-primary btn-hero'}
          onClick={props.onNewContract}
          data-tip={t('topbar.newContract')}
        >
          <Plus size={19} /> {!props.collapsed && t('topbar.newContract')}
        </button>
        {PAGES.map(({ key, labelKey, icon: Icon }) => (
          <button
            key={key}
            type="button"
            data-tip={t(labelKey)}
            className={props.page === key ? 'nav-pill nav-pill--active' : 'nav-pill'}
            onClick={() => props.onPageChange(key)}
          >
            <Icon size={18} /> {!props.collapsed && t(labelKey)}
            {!props.collapsed && key === 'recycle' && props.recycleCount > 0 && (
              <span className="badge badge--count mono">{props.recycleCount}</span>
            )}
          </button>
        ))}
      </nav>

      {/* ⑤ 分割线 + 实况信息栏 */}
      <SystemBlock collapsed={props.collapsed} />
    </aside>
  )
}
