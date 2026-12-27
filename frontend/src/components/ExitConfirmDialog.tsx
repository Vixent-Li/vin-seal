'use client'

/**
 * 关闭询问（微刻 CloseConfirmModal 同款语义，宣纸风）：
 * 「到任务栏 / 退出应用」二选 + 「记住我的选择」（写入偏好 closeBehavior，可在设置中改）。
 * 确认后由调用方执行动作（tray → hideToTray；quit → exitApp，前后端一块退）。
 */
import { useState } from 'react'

import { useT } from '@/lib/i18n'

export interface CloseDecision {
  action: 'tray' | 'quit'
  remember: boolean
}

interface ExitConfirmDialogProps {
  desktop: boolean
  onCancel: () => void
  onConfirm: (decision: CloseDecision) => void
}

const OPTIONS = [
  { value: 'tray', labelKey: 'close.trayOption', hintKey: 'close.trayHint' },
  { value: 'quit', labelKey: 'close.quitOption', hintKey: 'close.quitHint' },
] as const

export default function ExitConfirmDialog({ desktop, onCancel, onConfirm }: ExitConfirmDialogProps) {
  const t = useT()
  const [action, setAction] = useState<'tray' | 'quit'>('tray')
  const [remember, setRemember] = useState(false)

  return (
    <>
      <div className="modal-overlay" onClick={onCancel} />
      <div
        className="modal-card modal-card--pop"
        role="dialog"
        aria-modal="true"
        aria-label={t('close.title')}
        style={{
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          zIndex: 120,
          width: 'min(460px, 92vw)',
          padding: 'var(--gap-xl)',
        }}
      >
        <h2 style={{ margin: 0 }}>{t('close.title')}</h2>
        <p style={{ color: 'var(--text-secondary)', margin: '8px 0 0' }}>{t('close.subtitle')}</p>
        <div className="divider" />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-sm)' }}>
          {OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setAction(option.value)}
              className="bento-card"
              style={{
                textAlign: 'left',
                padding: 'var(--gap-md)',
                cursor: 'pointer',
                outline: action === option.value ? '2px solid var(--accent)' : 'none',
                color: 'var(--text-primary)',
              }}
            >
              <div style={{ fontWeight: 700 }}>{t(option.labelKey)}</div>
              <div style={{ color: 'var(--text-secondary)', fontSize: 15 }}>{t(option.hintKey)}</div>
            </button>
          ))}
        </div>

        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            margin: 'var(--gap-md) 0',
            cursor: 'pointer',
            color: 'var(--text-secondary)',
          }}
        >
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            style={{ width: 18, height: 18, accentColor: 'var(--accent)' }}
          />
          {t('close.remember')}
        </label>

        <div className="divider" />
        <div style={{ display: 'flex', gap: 'var(--gap-md)', justifyContent: 'flex-end' }}>
          <button className="btn btn-ghost" onClick={onCancel}>
            {t('close.cancel')}
          </button>
          <button className="btn btn-primary" disabled={!desktop} onClick={() => onConfirm({ action, remember })}>
            {t('close.confirm')}
          </button>
        </div>
        {!desktop && (
          <p className="mono" style={{ color: 'var(--text-secondary)', fontSize: 15, marginBottom: 0 }}>
            {t('exit.browserHint')}
          </p>
        )}
      </div>
    </>
  )
}
