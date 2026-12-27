'use client'

/**
 * 解密口令对话框（古典印章卡片风，禁原生 alert/confirm）：
 * - mode="setup"：首次使用强制设置口令，不可关闭；明示「口令丢失无法找回」，
 *   提供复制按钮，建议使用自己一定记得住的密码；
 * - mode="change"：设置页凭原口令变更，可关闭。
 * 变更走 POST /api/system/passphrase（SQLCipher rekey + config.json 落盘）。
 */
import { useEffect, useState } from 'react'

import { api } from '@/lib/api'
import { useT } from '@/lib/i18n'

interface PassphraseDialogProps {
  mode: 'setup' | 'change'
  onClose?: () => void
  onDone: () => void
}

const inputStyle = {
  width: '100%',
  boxSizing: 'border-box' as const,
  padding: '8px 12px',
  border: '1px solid var(--border-color)',
  borderRadius: 'var(--radius-sm)',
  background: 'var(--bg-card)',
  color: 'var(--text-primary)',
  fontSize: '15px',
  lineHeight: 1.7,
  fontFamily: "'Roboto Mono', 'Noto Sans SC', monospace",
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(ta)
      return ok
    } catch {
      return false
    }
  }
}

export default function PassphraseDialog({ mode, onClose, onDone }: PassphraseDialogProps) {
  const t = useT()
  const [oldValue, setOldValue] = useState('')
  const [newValue, setNewValue] = useState('')
  const [confirmValue, setConfirmValue] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  const dismissable = mode === 'change'

  useEffect(() => {
    if (!dismissable) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose?.()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [dismissable, onClose])

  const handleSubmit = async () => {
    const trimmed = newValue.trim()
    if (mode === 'change' && !oldValue) return setError(t('passphrase.wrongOld'))
    if (!trimmed) return setError(t('passphrase.empty'))
    if (trimmed !== confirmValue.trim()) return setError(t('passphrase.mismatch'))
    if (trimmed === 'admin') return setError(t('passphrase.defaultForbidden'))
    if (mode === 'change' && trimmed === oldValue) return setError(t('passphrase.same'))
    setBusy(true)
    setError('')
    try {
      await api.changePassphrase(oldValue, trimmed)
      onDone()
    } catch (err) {
      setError(t('passphrase.failed', { message: err instanceof Error ? err.message : String(err) }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="modal-overlay" onClick={() => dismissable && onClose?.()} />
      <div
        className="modal-card modal-card--pop"
        style={{
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          zIndex: 130,
          width: 'min(520px, 92vw)',
          padding: 'var(--gap-xl)',
        }}
      >
        <h2 style={{ marginTop: 0 }}>{mode === 'setup' ? t('passphrase.setupTitle') : t('passphrase.changeTitle')}</h2>
        <div className="divider" />
        <p style={{ marginTop: 0, lineHeight: 1.7 }}>{t('passphrase.setupDesc')}</p>
        <p style={{ color: 'var(--color-error, #b3453a)', lineHeight: 1.7 }}>{t('passphrase.warn')}</p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-md)' }}>
          {mode === 'change' && (
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ color: 'var(--text-secondary)' }}>{t('passphrase.old')}</span>
              <input
                type="password"
                value={oldValue}
                autoComplete="off"
                onChange={(e) => setOldValue(e.target.value)}
                style={inputStyle}
              />
            </label>
          )}
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ color: 'var(--text-secondary)' }}>{t('passphrase.new')}</span>
            <input
              type="password"
              value={newValue}
              autoComplete="off"
              onChange={(e) => setNewValue(e.target.value)}
              style={inputStyle}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ color: 'var(--text-secondary)' }}>{t('passphrase.confirm')}</span>
            <input
              type="password"
              value={confirmValue}
              autoComplete="off"
              onChange={(e) => setConfirmValue(e.target.value)}
              style={inputStyle}
            />
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-sm)' }}>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={!newValue}
              onClick={async () => setCopied(await copyText(newValue.trim()))}
            >
              {copied ? t('passphrase.copied') : t('passphrase.copy')}
            </button>
            <span style={{ color: 'var(--text-secondary)' }}>{t('passphrase.advice')}</span>
          </div>
        </div>

        {error && <p style={{ color: 'var(--color-error, #b3453a)' }}>{error}</p>}

        <div className="divider" />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--gap-sm)' }}>
          {dismissable && (
            <button className="btn btn-ghost" onClick={() => onClose?.()} disabled={busy}>
              {t('common.cancel')}
            </button>
          )}
          <button className="btn btn-primary" onClick={() => void handleSubmit()} disabled={busy}>
            {mode === 'setup' ? t('passphrase.save') : t('passphrase.change')}
          </button>
        </div>
      </div>
    </>
  )
}
