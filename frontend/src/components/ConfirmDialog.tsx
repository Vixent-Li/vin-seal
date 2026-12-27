'use client'

import type { ReactNode } from 'react'

import { useT } from '@/lib/i18n'

/** 印章装饰字（视觉元素，非文案）。 */
const SEAL_GLYPH = '印' // i18n-exempt 印章装饰字形

interface ConfirmDialogProps {
  title: string
  body: ReactNode
  confirmLabel: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}

/** 通用确认弹窗（古典印章卡片风，替代 window.confirm）。 */
export default function ConfirmDialog({ title, body, confirmLabel, danger, onConfirm, onCancel }: ConfirmDialogProps) {
  const t = useT()
  return (
    <>
      <div className="modal-overlay" onClick={onCancel} />
      <div
        className="modal-card modal-card--pop"
        style={{
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          zIndex: 120,
          width: 'min(520px, 92vw)',
          padding: 'var(--gap-xl)',
          textAlign: 'center',
        }}
      >
        <div
          className="mono"
          style={{
            width: 72,
            height: 72,
            margin: '0 auto var(--gap-md)',
            borderRadius: '50%',
            border: '2px solid var(--accent)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 30,
            color: 'var(--accent)',
          }}
        >
          {SEAL_GLYPH}
        </div>
        <h2 style={{ margin: 0 }}>{title}</h2>
        <div className="divider" />
        <div style={{ color: 'var(--text-secondary)', margin: 0, lineHeight: 1.7 }}>{body}</div>
        <div className="divider" />
        <div style={{ display: 'flex', gap: 'var(--gap-md)', justifyContent: 'center' }}>
          <button className="btn btn-ghost" style={{ minWidth: 130 }} onClick={onCancel}>
            {t('dialog.cancel')}
          </button>
          <button className={danger ? 'btn btn-danger' : 'btn btn-primary'} style={{ minWidth: 130 }} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </>
  )
}
