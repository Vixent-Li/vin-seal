'use client'

/**
 * 自动更新对话框（古典印章卡片风，禁原生 alert/confirm）：
 * 发现新版 → 更新日志 → 下载并更新（进度）→ SHA256 校验 → 退出完成更新（通道 A）。
 * 进度来自 backend/services/updater.py 状态机（/api/update/state 轮询 500ms），
 * 校验通过后落盘 PowerShell 更新脚本并退出主程序（脚本负责备份/覆盖/重启/回滚）。
 */
import { useEffect, useRef, useState } from 'react'

import { api, type UpdateInfo, type UpdateState } from '@/lib/api'
import { native } from '@/lib/bridge'
import { useT } from '@/lib/i18n'

interface UpdateDialogProps {
  info: UpdateInfo
  onClose: () => void
}

function formatMB(bytes: number): string {
  return `${(Math.max(0, bytes) / 1024 / 1024).toFixed(1)}MB`
}

export default function UpdateDialog({ info, onClose }: UpdateDialogProps) {
  const t = useT()
  const [state, setState] = useState<UpdateState | null>(null)
  const [restarting, setRestarting] = useState(false)
  const timerRef = useRef<number | null>(null)

  const phase = state?.phase ?? 'idle'
  const busy = restarting || phase === 'downloading' || phase === 'verifying' || phase === 'applying'
  const percent =
    state && state.total > 0 ? Math.min(100, Math.round((state.received / state.total) * 100)) : 0

  const stopPolling = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
  }

  useEffect(() => () => stopPolling(), [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const fail = (message: string) => {
    stopPolling()
    setState({ phase: 'error', received: 0, total: 0, message, latest: info.latest })
  }

  /** 应用更新：脚本落盘并拉起 → 退出主程序（脚本等 PID 消亡后完成替换） */
  const handleApply = async () => {
    try {
      await api.applyUpdate()
      setState({ phase: 'applying', received: 0, total: 0, message: '', latest: info.latest })
      await native.exitApp().catch(() => undefined)
    } catch (err) {
      fail(t('update.failed', { message: err instanceof Error ? err.message : String(err) }))
    }
  }

  /** 下载 → 校验（状态机驱动）→ 就绪后自动进入应用阶段 */
  const handleInstall = async () => {
    try {
      await api.startUpdateDownload()
    } catch (err) {
      fail(t('update.failed', { message: err instanceof Error ? err.message : String(err) }))
      return
    }
    setState({ phase: 'downloading', received: 0, total: 0, message: '', latest: info.latest })
    stopPolling()
    timerRef.current = window.setInterval(() => {
      void (async () => {
        try {
          const next = await api.getUpdateState()
          setState(next)
          if (next.phase === 'ready') {
            stopPolling()
            // 不立即消失：先亮"即将重启完成更新"视图（约 4.5s），避免"已经结束"错觉
            setRestarting(true)
            window.setTimeout(() => {
              void handleApply()
            }, 4500)
          } else if (next.phase === 'error') {
            stopPolling()
          }
        } catch (err) {
          fail(t('update.failed', { message: err instanceof Error ? err.message : String(err) }))
        }
      })()
    }, 500)
  }

  return (
    <>
      <div className="modal-overlay" onClick={() => !busy && onClose()} />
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
        <h2 style={{ marginTop: 0 }}>{t('update.foundTitle', { version: info.latest })}</h2>
        <div className="divider" />
        <p style={{ color: 'var(--text-secondary)' }}>{t('update.notes')}</p>
        <div
          style={{
            maxHeight: '260px',
            overflowY: 'auto',
            lineHeight: 1.7,
            whiteSpace: 'pre-wrap',
            padding: '8px 12px',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-sm)',
          }}
        >
          {info.notes.trim() || t('update.notesEmpty')}
        </div>

        {(busy || phase === 'error') && (
          <div style={{ marginTop: 'var(--gap-md)' }}>
            {restarting && (
              <>
                <div className="update-marquee" />
                <p style={{ marginTop: 10, fontWeight: 600 }}>{t('update.installing')}</p>
                <p style={{ color: 'var(--text-secondary)', lineHeight: 1.7 }}>{t('update.installNotice')}</p>
              </>
            )}
            {!restarting && busy && (
              <>
                <div
                  style={{
                    height: '8px',
                    overflow: 'hidden',
                    borderRadius: 'var(--radius-xs, 4px)',
                    background: 'var(--bg-hover)',
                  }}
                >
                  <div
                    style={{
                      height: '100%',
                      width: phase === 'downloading' ? `${percent}%` : '100%',
                      background: 'var(--accent)',
                      transition: 'width var(--transition)',
                    }}
                  />
                </div>
                <p style={{ color: 'var(--text-secondary)' }}>
                  {phase === 'downloading' &&
                    t('update.downloading', {
                      received: formatMB(state?.received ?? 0),
                      total: formatMB(state?.total ?? 0),
                    })}
                  {phase === 'verifying' && t('update.verifying')}
                  {phase === 'applying' && t('update.applying')}
                </p>
              </>
            )}
            {phase === 'error' && (
              <p style={{ color: 'var(--color-error, #b3453a)' }}>
                {state?.message || t('update.failed', { message: '' })}
              </p>
            )}
          </div>
        )}

        <div className="divider" />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--gap-sm)' }}>
          {phase === 'error' ? (
            <button className="btn btn-primary" onClick={onClose}>
              {t('dialog.gotIt')}
            </button>
          ) : (
            <>
              <button className="btn btn-ghost" onClick={onClose} disabled={busy}>
                {t('update.later')}
              </button>
              <button className="btn btn-primary" onClick={() => void handleInstall()} disabled={busy}>
                {t('update.install')}
              </button>
            </>
          )}
        </div>
      </div>
    </>
  )
}
