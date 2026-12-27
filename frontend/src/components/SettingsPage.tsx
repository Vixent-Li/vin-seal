'use client'

import { useState } from 'react'
import { Download, FolderOpen, Info, KeyRound, LogOut, Palette, RefreshCw, SlidersHorizontal, UserCheck } from 'lucide-react'

import { api, type Preferences, type UpdateInfo } from '@/lib/api'
import { APP_SEMVER, APP_VERSION } from '@/components/AboutDialog'
import PassphraseDialog from '@/components/PassphraseDialog'
import { useT } from '@/lib/i18n'
import type { Page } from '@/lib/nav'

export type { Page }

interface SettingsPageProps {
  prefs: Preferences
  onPatchPrefs: (patch: Preferences) => void
  onNotice: (title: string, body: string) => void
  onEnvCheck: () => void
  onOpenAbout: () => void
  onExport: () => void
  onOpenArchive: () => void
  onExit: () => void
  /** 检查发现新版时上抛（由主界面挂自动更新对话框） */
  onUpdateFound?: (info: UpdateInfo) => void
}

const THEME_OPTIONS = [
  { value: 'light', labelKey: 'settings.themeLight' },
  { value: 'dark', labelKey: 'settings.themeDark' },
] as const

const CLOSE_OPTIONS = [
  { value: 'ask', labelKey: 'settings.closeAsk' },
  { value: 'tray', labelKey: 'settings.closeTray' },
  { value: 'quit', labelKey: 'settings.closeQuit' },
] as const

/** 6 种强调配色（ADR-018：无「经典」，6 选 1，亮/暗双主题各配一套）。 */
const ACCENT_OPTIONS = [
  { value: 'cinnabar', labelKey: 'settings.accentCinnabar', swatch: 'cinnabar' },
  { value: 'amber', labelKey: 'settings.accentAmber', swatch: 'amber' },
  { value: 'jade', labelKey: 'settings.accentJade', swatch: 'jade' },
  { value: 'indigo', labelKey: 'settings.accentIndigo', swatch: 'indigo' },
  { value: 'rosewood', labelKey: 'settings.accentRosewood', swatch: 'rosewood' },
  { value: 'slate', labelKey: 'settings.accentSlate', swatch: 'slate' },
] as const

const FONT_OPTIONS = [
  { value: 1, labelKey: 'settings.fontStandard' },
  { value: 1.15, labelKey: 'settings.fontLarge' },
  { value: 1.3, labelKey: 'settings.fontXlarge' },
] as const

const DEFAULT_FIELDS: { key: 'counterparty_name' | 'our_owner' | 'party_owner'; labelKey: string }[] = [
  { key: 'counterparty_name', labelKey: 'settings.fieldCounterparty' },
  { key: 'our_owner', labelKey: 'settings.fieldOurOwner' },
  { key: 'party_owner', labelKey: 'settings.fieldPartyOwner' },
]

/** 系统设置页：外观（主题/配色/字号）、表单默认预填、数据维护、退出、关于。 */
export default function SettingsPage({ prefs, onPatchPrefs, onNotice, onEnvCheck, onOpenAbout, onExport, onOpenArchive, onExit, onUpdateFound }: SettingsPageProps) {
  const t = useT()
  const ui = prefs.ui ?? {}
  const defaults = prefs.form_defaults ?? {}

  // 自动更新（docs/update-design.md §5-5：更新可关，偏好随 prefs.ui 持久化）
  const [checking, setChecking] = useState(false)
  const [updateStatus, setUpdateStatus] = useState('')
  const [passOpen, setPassOpen] = useState(false)

  const handleCheckUpdate = () => {
    setChecking(true)
    setUpdateStatus(t('update.checking'))
    api
      .checkUpdate()
      .then((info) => {
        if (info.has_update) {
          setUpdateStatus(t('update.foundTitle', { version: info.latest }))
          onUpdateFound?.(info)
        } else {
          setUpdateStatus(t('update.upToDate'))
        }
      })
      .catch((err: Error) => setUpdateStatus(t('update.failed', { message: err.message })))
      .finally(() => setChecking(false))
  }

  const seg = <T extends string | number | boolean>(value: T, active: T, onPick: (v: T) => void, label: string) => (
    <button
      type="button"
      className={value === active ? 'seg__option seg__option--active' : 'seg__option'}
      onClick={() => onPick(value)}
    >
      {label}
    </button>
  )

  return (
    <div className="settings">
      <section className="settings__section">
        <h3>
          <Palette size={20} /> {t('settings.appearance')}
        </h3>
        <p className="settings__desc">{t('settings.appearanceDesc')}</p>

        <div className="settings__row">
          <span className="settings__row-label">{t('settings.theme')}</span>
          <div className="seg">
            {THEME_OPTIONS.map((o) => seg(o.value, ui.theme ?? 'light', (v) => onPatchPrefs({ ui: { theme: v } }), t(o.labelKey)))}
          </div>
        </div>
        <div className="settings__row">
          <span className="settings__row-label">{t('settings.closeBehavior')}</span>
          <div className="seg">
            {CLOSE_OPTIONS.map((o) =>
              seg(o.value, ui.closeBehavior ?? 'ask', (v) => onPatchPrefs({ ui: { closeBehavior: v } }), t(o.labelKey)),
            )}
          </div>
        </div>
        <div className="settings__row">
          <span className="settings__row-label">{t('settings.accent')}</span>
          <div className="seg seg--swatch">
            {ACCENT_OPTIONS.map((o) => (
              <button
                key={o.value}
                type="button"
                className={ui.accent === o.value || (!ui.accent && o.value === 'cinnabar') ? 'seg__option seg__option--active' : 'seg__option'}
                onClick={() => onPatchPrefs({ ui: { accent: o.value } })}
              >
                <span className={`accent-swatch accent-swatch--${o.swatch}`} /> {t(o.labelKey)}
              </button>
            ))}
          </div>
        </div>
        <div className="settings__row">
          <span className="settings__row-label">{t('settings.fontSize')}</span>
          <div className="seg">
            {FONT_OPTIONS.map((o) => seg(o.value, ui.fontScale ?? 1, (v) => onPatchPrefs({ ui: { fontScale: v } }), t(o.labelKey)))}
          </div>
        </div>
      </section>

      <section className="settings__section">
        <h3>
          <UserCheck size={20} /> {t('settings.formDefaults')}
        </h3>
        <p className="settings__desc">{t('settings.formDefaultsDesc')}</p>
        {DEFAULT_FIELDS.map(({ key, labelKey }) => {
          const pinned = defaults[key]
          return (
            <div className="settings__row" key={key}>
              <span className="settings__row-label">{t(labelKey)}</span>
              {pinned ? (
                <>
                  <span className="mono" style={{ color: 'var(--accent)' }}>{pinned}</span>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      const next = { ...defaults }
                      delete next[key]
                      onPatchPrefs({ form_defaults: next })
                      onNotice(t('settings.formDefaults'), t('settings.clearedDefault', { label: t(labelKey) }))
                    }}
                  >
                    {t('settings.clear')}
                  </button>
                </>
              ) : (
                <span style={{ color: 'var(--text-secondary)' }}>{t('settings.notSet')}</span>
              )}
            </div>
          )
        })}
      </section>

      <section className="settings__section">
        <h3>
          <SlidersHorizontal size={20} /> {t('settings.dataMaintenance')}
        </h3>
        <p className="settings__desc">{t('settings.dataDesc')}</p>
        <div className="settings__row">
          <button type="button" className="btn btn-ghost" onClick={onOpenArchive}>
            <FolderOpen size={18} /> {t('settings.openArchive')}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onExport}>
            <Download size={18} /> {t('settings.exportPackage')}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onEnvCheck}>
            <Info size={18} /> {t('settings.envCheck')}
          </button>
          <button type="button" className="btn btn-danger" onClick={onExit}>
            <LogOut size={18} /> {t('settings.exitApp')}
          </button>
        </div>
      </section>

      <section className="settings__section">
        <h3>
          <RefreshCw size={20} /> {t('update.title')}
        </h3>
        <p className="settings__desc">{updateStatus || t('update.autoCheckHint')}</p>
        <div className="settings__row">
          <span className="settings__row-label">{t('update.currentVersion', { version: APP_SEMVER })}</span>
          <button type="button" className="btn btn-ghost" onClick={handleCheckUpdate} disabled={checking}>
            <RefreshCw size={18} /> {checking ? t('update.checking') : t('update.checkNow')}
          </button>
        </div>
        <div className="settings__row">
          <span className="settings__row-label">{t('update.autoCheck')}</span>
          {seg(
            true,
            ui.autoUpdate !== false,
            (v) => onPatchPrefs({ ui: { autoUpdate: v } }),
            t('settings.updateAutoOn'),
          )}
          {seg(
            false,
            ui.autoUpdate !== false,
            (v) => onPatchPrefs({ ui: { autoUpdate: v } }),
            t('settings.updateAutoOff'),
          )}
        </div>
      </section>

      <section className="settings__section">
        <h3>
          <KeyRound size={20} /> {t('passphrase.changeTitle')}
        </h3>
        <p className="settings__desc">{t('passphrase.settingsHint')}</p>
        <div className="settings__row">
          <button type="button" className="btn btn-ghost" onClick={() => setPassOpen(true)}>
            <KeyRound size={18} /> {t('passphrase.change')}
          </button>
        </div>
        {passOpen && (
          <PassphraseDialog
            mode="change"
            onClose={() => setPassOpen(false)}
            onDone={() => {
              setPassOpen(false)
              onNotice(t('passphrase.changeTitle'), t('passphrase.changed'))
            }}
          />
        )}
      </section>

      <section className="settings__section">
        <h3>
          <Info size={20} /> {t('settings.about')}
        </h3>
        <dl className="settings__about">
          <dt>{t('about.appName')}</dt>
          <dd>{t('about.appNameValue')}</dd>
          <dt>{t('about.developer')}</dt>
          <dd>VINLAB</dd>
          <dt>{t('about.version')}</dt>
          <dd className="mono">{APP_VERSION}</dd>
          <dt>{t('about.github')}</dt>
          <dd className="mono">github.com/Vixent-Li</dd>
          <dt>{t('about.email')}</dt>
          <dd className="mono">vinerjason@qq.com</dd>
          <dt>{t('about.license')}</dt>
          <dd className="mono">MIT License</dd>
          <dt>{t('about.dataSecurity')}</dt>
          <dd className="mono">AES-256</dd>
        </dl>
        <div className="settings__row" style={{ marginTop: 'var(--gap-md)' }}>
          <button type="button" className="btn btn-primary" onClick={onOpenAbout}>
            {t('settings.openAbout')}
          </button>
        </div>
      </section>
    </div>
  )
}
