'use client'

import type { ReactNode } from 'react'

import { useT } from '@/lib/i18n'

interface InfoDialogProps {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}

/** 通用信息弹窗（古典印章卡片风，替代 window.alert / 原生 MessageBox）。 */
export default function InfoDialog({ title, onClose, children, footer }: InfoDialogProps) {
  const t = useT()
  return (
    <>
      <div className="modal-overlay" onClick={onClose} />
      <div
        className="modal-card modal-card--pop"
        style={{
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          zIndex: 120,
          width: 'min(560px, 92vw)',
          padding: 'var(--gap-xl)',
        }}
      >
        <h2 style={{ marginTop: 0 }}>{title}</h2>
        <div className="divider" />
        <div style={{ lineHeight: 1.7 }}>{children}</div>
        <div className="divider" />
        {footer ?? (
          <button className="btn btn-primary" onClick={onClose}>
            {t('dialog.gotIt')}
          </button>
        )}
      </div>
    </>
  )
}
