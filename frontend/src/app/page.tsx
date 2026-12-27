'use client'

/**
 * 微章主壳（App.tsx 移植）：四视图（总览/合同/回收站/设置）+ 抽屉/表单模态。
 * 2026-12-28 裁剪：预览引擎废止（env 自检只显 WebView2）、退出事件更名 vin-seal:request-exit。
 */
import { useCallback, useEffect, useState } from 'react'

import AboutDialog from '@/components/AboutDialog'
import AppSidebar from '@/components/AppSidebar'
import ContractDetailDrawer from '@/components/ContractDetailDrawer'
import ContractFormModal from '@/components/ContractFormModal'
import DashboardPage from '@/components/DashboardPage'
import ExitConfirmDialog from '@/components/ExitConfirmDialog'
import InfoDialog from '@/components/InfoDialog'
import RecyclePage from '@/components/RecyclePage'
import SettingsPage from '@/components/SettingsPage'
import PassphraseDialog from '@/components/PassphraseDialog'
import UpdateDialog from '@/components/UpdateDialog'
import ContractWorkbench from '@/components/ContractWorkbench'
import { api, type Contract, type Preferences, type UpdateInfo } from '@/lib/api'
import { type EnvReport, isDesktop, native } from '@/lib/bridge'
import { pickReadableInk, pickTextColor } from '@/lib/contrast'
import { useI18n, useT } from '@/lib/i18n'
import type { Page } from '@/lib/nav'
import { runExportFlow, runOpenArchiveFlow } from '@/lib/ops'

type FormTarget = { mode: 'create' } | { mode: 'edit'; id: number }

function bootstrapTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light' // 静态预渲染阶段
  try {
    const saved = localStorage.getItem('vin-seal-theme')
    if (saved === 'dark' || saved === 'light') return saved
  } catch {
    // 隐私模式等异常
  }
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

const ACCENTS = ['cinnabar', 'amber', 'jade', 'indigo', 'rosewood', 'slate'] as const

/** 以对比度算法为强调色枚举自动生成前景/后景色（任何底色下可读 + 与强调色系同源的可读墨色） */
function applyContrastText() {
  const root = document.documentElement
  const cs = getComputedStyle(root)
  const theme = root.dataset.theme === 'dark' ? 'dark' : 'light'
  const pageBg = cs.getPropertyValue('--bg-page').trim()
  const accent = cs.getPropertyValue('--accent').trim()
  if (pageBg && accent) {
    root.style.setProperty('--accent-ink', pickReadableInk(accent, pageBg, theme))
  }
  for (const [bgVar, fgVar] of [
    ['--accent', '--accent-contrast'],
    ['--accent-strong', '--accent-strong-contrast'],
    ['--danger', '--danger-contrast'],
    ['--warning', '--warning-contrast'],
  ] as const) {
    const bg = getComputedStyle(root).getPropertyValue(bgVar).trim()
    if (bg) root.style.setProperty(fgVar, pickTextColor(bg))
  }
}

/** 应用用户偏好（主题 / 强调色 / 字号：zoom 全局缩放，受最小字号地板 15px 约束） */
function applyUiPrefs(ui: Preferences['ui'], themeFallback: 'light' | 'dark') {
  const root = document.documentElement
  const theme = ui?.theme ?? themeFallback
  root.dataset.theme = theme
  const accent = ui?.accent
  root.dataset.accent = accent && (ACCENTS as readonly string[]).includes(accent) ? accent : 'cinnabar'
  root.style.zoom = String(ui?.fontScale ?? 1)
  applyContrastText()
  try {
    localStorage.setItem('vin-seal-theme', theme)
  } catch {
    // 忽略
  }
}

export default function HomePage() {
  const t = useT()
  const { lang, setLang } = useI18n()
  const [page, setPage] = useState<Page>('overview')
  const [prefs, setPrefs] = useState<Preferences>({})
  const [themeFallback] = useState(bootstrapTheme)
  const currentTheme: 'light' | 'dark' = prefs.ui?.theme ?? themeFallback
  const currentTimezone =
    prefs.ui?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'Asia/Shanghai'
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [query, setQuery] = useState('')
  const [contracts, setContracts] = useState<Contract[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [formTarget, setFormTarget] = useState<FormTarget | null>(null)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [exitOpen, setExitOpen] = useState(false)
  const [notice, setNotice] = useState<{ title: string; body: string } | null>(null)
  const [envInfo, setEnvInfo] = useState<EnvReport | null>(null)
  const [recycleCount, setRecycleCount] = useState(0)
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null)
  const [passphraseSetup, setPassphraseSetup] = useState(false)

  /* 首次使用：默认解密口令强制变更引导（不可关闭，口令丢失无法找回） */
  useEffect(() => {
    api
      .getSystemInfo()
      .then((info) => {
        if (info.passphrase_is_default) setPassphraseSetup(true)
      })
      .catch(() => undefined)
  }, [])

  /* 自动检查更新（docs/update-design.md §4/§5）：启动延迟 30s，仅打包版提示新版，失败静默 */
  const autoUpdate = prefs.ui?.autoUpdate !== false
  useEffect(() => {
    if (!autoUpdate) return
    const timer = setTimeout(() => {
      api
        .checkUpdate()
        .then((info) => {
          if (info.frozen && info.has_update) setUpdateInfo(info)
        })
        .catch(() => undefined)
    }, 30000)
    return () => clearTimeout(timer)
  }, [autoUpdate])

  const loadContracts = useCallback((q: string) => {
    setLoading(true)
    api
      .listContracts(q)
      .then((res) => {
        setContracts(res.items)
        setTotal(res.total)
        setError(null)
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false))
  }, [])

  const loadRecycleCount = useCallback(() => {
    api
      .getRecycleBin()
      .then((res) => setRecycleCount(res.total + res.contract_total))
      .catch(() => setRecycleCount(0))
  }, [])

  // 首次加载：偏好 + 合同 + 回收站角标
  useEffect(() => {
    api
      .getPreferences()
      .then((res) => {
        setPrefs(res.prefs ?? {})
        applyUiPrefs(res.prefs?.ui, themeFallback)
        setSidebarCollapsed(res.prefs?.ui?.sidebarCollapsed ?? false)
      })
      .catch(() => applyUiPrefs(undefined, themeFallback))
    loadContracts('')
    loadRecycleCount()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 桌面壳事件桥（窗口关闭被拦下 → 按关闭行为分流：到任务栏 / 退出 / 询问）
  const handleCloseRequest = useCallback(async () => {
    const behavior = prefs.ui?.closeBehavior ?? 'ask'
    if (!isDesktop() || behavior === 'ask') {
      setExitOpen(true)
      return
    }
    if (behavior === 'tray') {
      void native.hideToTray()
      return
    }
    void native.exitApp()
  }, [prefs])

  useEffect(() => {
    window.addEventListener('vin-seal:request-exit', handleCloseRequest)
    return () => {
      window.removeEventListener('vin-seal:request-exit', handleCloseRequest)
    }
  }, [handleCloseRequest])

  const handleExitDecision = (decision: { action: 'tray' | 'quit'; remember: boolean }) => {
    setExitOpen(false)
    if (decision.remember) {
      patchPrefs({ ui: { closeBehavior: decision.action } })
    }
    if (!isDesktop()) return
    if (decision.action === 'tray') {
      void native.hideToTray()
    } else {
      void native.exitApp()
    }
  }

  /** 偏好变更即应用 + 持久化（存加密库 settings 表） */
  const patchPrefs = useCallback(
    (patch: Preferences) => {
      setPrefs((prev) => {
        const next: Preferences = {
          ...prev,
          ...patch,
          ui: { ...prev.ui, ...patch.ui },
          form_defaults: patch.form_defaults !== undefined ? patch.form_defaults : prev.form_defaults,
        }
        applyUiPrefs(next.ui, themeFallback)
        api.savePreferences(next).catch(() => undefined)
        return next
      })
    },
    [themeFallback],
  )

  const handleExport = async () => {
    setNotice({ title: t('app.exportTitle'), body: t('app.exportRunning') })
    setNotice({ title: t('app.exportTitle'), body: await runExportFlow() })
  }

  const handleOpenArchive = async () => {
    const message = await runOpenArchiveFlow()
    if (message) setNotice({ title: t('app.openArchiveTitle'), body: message })
  }

  const handleEnvCheck = async () => {
    try {
      setEnvInfo(await native.envReport())
    } catch (e) {
      setNotice({ title: t('app.envCheckTitle'), body: t('app.envCheckFailed', { message: (e as Error).message }) })
    }
  }

  const handleToggleTheme = () => {
    patchPrefs({ ui: { theme: currentTheme === 'light' ? 'dark' : 'light' } })
  }

  return (
    <div className="app-shell app-shell--sided">
      <AppSidebar
        page={page}
        theme={currentTheme}
        lang={lang}
        timezone={currentTimezone}
        collapsed={sidebarCollapsed}
        recycleCount={recycleCount}
        onPageChange={setPage}
        onNewContract={() => setFormTarget({ mode: 'create' })}
        onToggleTheme={handleToggleTheme}
        onToggleLang={() => setLang(lang === 'zh-CN' ? 'en-US' : 'zh-CN')}
        onTimezoneChange={(tz) => patchPrefs({ ui: { timezone: tz } })}
        onCollapsedChange={(c) => {
          setSidebarCollapsed(c)
          patchPrefs({ ui: { sidebarCollapsed: c } })
        }}
      />

      <main className="workspace">
        <div className="workspace__main" key={page}>
          {page === 'overview' && (
            <DashboardPage
              onOpenContract={(id) => setSelectedId(id)}
              onGotoContracts={() => setPage('contracts')}
            />
          )}

          {page === 'contracts' && (
            <ContractWorkbench
              contracts={contracts}
              total={total}
              loading={loading}
              error={error}
              onSearch={(q) => {
                setQuery(q)
                loadContracts(q)
              }}
              onRowClick={(contract) => setSelectedId(contract.id)}
            />
          )}

          {page === 'recycle' && (
            <RecyclePage
              onChanged={() => {
                loadContracts(query)
                loadRecycleCount()
              }}
              onNotice={(title, body) => setNotice({ title, body })}
            />
          )}

          {page === 'settings' && (
            <SettingsPage
              prefs={prefs}
              onPatchPrefs={patchPrefs}
              onNotice={(title, body) => setNotice({ title, body })}
              onEnvCheck={handleEnvCheck}
              onOpenAbout={() => setAboutOpen(true)}
              onExport={handleExport}
              onOpenArchive={handleOpenArchive}
              onExit={() => setExitOpen(true)}
              onUpdateFound={setUpdateInfo}
            />
          )}
        </div>
      </main>

      {selectedId !== null && (
        <ContractDetailDrawer
          contractId={selectedId}
          onClose={() => setSelectedId(null)}
          onChanged={() => {
            loadContracts(query)
            loadRecycleCount()
          }}
          onEdit={(id) => setFormTarget({ mode: 'edit', id })}
        />
      )}

      {formTarget && (
        <ContractFormModal
          contractId={formTarget.mode === 'edit' ? formTarget.id : null}
          formDefaults={prefs.form_defaults}
          onDefaultsChange={(defaults) => patchPrefs({ form_defaults: defaults })}
          onClose={() => setFormTarget(null)}
          onSaved={(id) => {
            setFormTarget(null)
            setSelectedId(id)
            loadContracts(query)
            loadRecycleCount()
          }}
        />
      )}

      {aboutOpen && <AboutDialog onClose={() => setAboutOpen(false)} />}

      {updateInfo && <UpdateDialog info={updateInfo} onClose={() => setUpdateInfo(null)} />}

      {passphraseSetup && <PassphraseDialog mode="setup" onDone={() => setPassphraseSetup(false)} />}

      {notice && (
        <InfoDialog title={notice.title} onClose={() => setNotice(null)}>
          <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{notice.body}</p>
        </InfoDialog>
      )}

      {envInfo && (
        <InfoDialog title={t('env.title')} onClose={() => setEnvInfo(null)}>
          <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 'var(--gap-sm) var(--gap-lg)', margin: 0 }}>
            <dt style={{ color: 'var(--text-secondary)' }}>{t('env.webview2')}</dt>
            <dd style={{ margin: 0 }} className="mono">
              {envInfo.webview2.ok
                ? t('env.webview2Installed', { version: envInfo.webview2.version ?? t('env.unknownVersion') })
                : t('env.webview2Missing', { hint: envInfo.webview2.hint ?? '' })}
            </dd>
          </dl>
        </InfoDialog>
      )}

      {exitOpen && (
        <ExitConfirmDialog
          desktop={isDesktop()}
          onCancel={() => setExitOpen(false)}
          onConfirm={handleExitDecision}
        />
      )}
    </div>
  )
}
