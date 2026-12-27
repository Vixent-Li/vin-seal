'use client'

import { useCallback, useEffect, useState, type MouseEvent } from 'react'
import { FileX2, RefreshCw, Trash2, Undo2 } from 'lucide-react'

import { api, type Contract, type RecycleBin, type RecycleFileItem } from '@/lib/api'
import { isDesktop, native } from '@/lib/bridge'
import { useT } from '@/lib/i18n'
import ConfirmDialog from '@/components/ConfirmDialog'

// 全角括号（排版标点，非文案）
const PAREN_OPEN = '（' // i18n-exempt 全角括号
const PAREN_CLOSE = '）' // i18n-exempt 全角括号

interface RecyclePageProps {
  onChanged: () => void
  onNotice: (title: string, body: string) => void
}

/** 回收区域（整页）：已删除合同 + 已删除单据文件的还原 / 清空（三级假删除中间态）。 */
export default function RecyclePage({ onChanged, onNotice }: RecyclePageProps) {
  const t = useT()
  const [bin, setBin] = useState<RecycleBin | null>(null)
  const [contracts, setContracts] = useState<Contract[]>([])
  const [error, setError] = useState<string | null>(null)
  const [confirmEmpty, setConfirmEmpty] = useState(false)

  const load = useCallback(() => {
    api
      .getRecycleBin()
      .then(setBin)
      .catch((e: Error) => setError(e.message))
    api
      .listContracts('', 'deleted')
      .then((res) => setContracts(res.items))
      .catch(() => setContracts([]))
  }, [])

  useEffect(load, [load])

  const restoreFile = (id: number) => {
    api
      .restoreAttachment(id)
      .then(() => {
        load()
        onChanged()
        onNotice(t('recycle.restoreSuccessTitle'), t('recycle.restoreFileSuccessBody'))
      })
      .catch((e: Error) => onNotice(t('recycle.restoreFailedTitle'), e.message))
  }

  const restoreContract = (id: number) => {
    api
      .restoreContract(id)
      .then(() => {
        load()
        onChanged()
        onNotice(t('recycle.restoreSuccessTitle'), t('recycle.restoreContractSuccessBody'))
      })
      .catch((e: Error) => onNotice(t('recycle.restoreFailedTitle'), e.message))
  }

  /** 另存为：桌面态走原生保存对话框（SAVE_DIALOG）复制副本；浏览器态走 <a href> 浏览器下载。 */
  const handleSaveAs = async (e: MouseEvent<HTMLAnchorElement>, item: RecycleFileItem) => {
    if (!isDesktop()) return // 浏览器态：保持 <a href> 原生下载
    e.preventDefault()
    try {
      const res = await native.saveAttachment(item.id)
      if (res === 'download') {
        window.open(api.downloadUrl(item.id), '_blank')
        return
      }
      if (res.cancelled) return
      if (!res.ok) onNotice(t('recycle.saveAsFailed'), res.error ?? t('ops.unknownError'))
    } catch (err) {
      onNotice(t('recycle.saveAsFailed'), (err as Error).message)
    }
  }

  const emptyRecycle = () => {
    api
      .emptyRecycleBin()
      .then(() => {
        setConfirmEmpty(false)
        load()
        onChanged()
        onNotice(t('recycle.emptyDoneTitle'), t('recycle.emptyDoneBody'))
      })
      .catch((e: Error) => {
        setConfirmEmpty(false)
        onNotice(t('recycle.emptyFailedTitle'), e.message)
      })
  }

  return (
    <div className="dash-page">
      <header className="dash-head">
        <h1 className="dash-head__title">{t('recycle.title')}</h1>
        <p className="dash-head__sub">
          {t('recycle.subtitle')}
          {PAREN_OPEN}<span className="mono">{contracts.length}</span> {t('recycle.countContracts')} ·{' '}
          <span className="mono">{bin ? bin.items.length : 0}</span> {t('recycle.countFiles')}{PAREN_CLOSE}
        </p>
      </header>

      {error && <div className="empty-hint">{t('recycle.loadFailed', { message: error })}</div>}

      <section className="dash-panel" aria-label={t('recycle.deletedContracts')}>
        <h2 className="dash-panel__title">
          <Trash2 size={20} /> {t('recycle.deletedContracts')}{PAREN_OPEN}<span className="mono">{contracts.length}</span>{PAREN_CLOSE}
        </h2>
        {contracts.length === 0 ? (
          <div className="dash-empty">{t('recycle.emptyContracts')}</div>
        ) : (
          <div className="recycle-grid">
            {contracts.map((contract) => (
              <div key={contract.id} className="card recycle-card">
                <div className="recycle-card__head">
                  <span className="mono recycle-card__no">{contract.our_contract_no}</span>
                  <button className="btn btn-ghost" onClick={() => restoreContract(contract.id)}>
                    <Undo2 size={17} /> {t('recycle.restore')}
                  </button>
                </div>
                <strong className="recycle-card__name">{contract.contract_name}</strong>
                <div className="recycle-card__meta">
                  {contract.counterparty_name} · {t('recycle.signedOn')} <span className="mono">{contract.sign_date}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="dash-panel" aria-label={t('recycle.deletedFiles')}>
        <h2 className="dash-panel__title">
          <FileX2 size={20} /> {t('recycle.deletedFiles')}{PAREN_OPEN}<span className="mono">{bin ? bin.items.length : 0}</span>{PAREN_CLOSE}
        </h2>
        {!bin || bin.items.length === 0 ? (
          <div className="dash-empty">{t('recycle.emptyFiles')}</div>
        ) : (
          <div className="recycle-grid">
            {bin.items.map((item) => (
              <div key={item.id} className="card recycle-card">
                <div className="recycle-card__head">
                  <span className="recycle-card__doc">{item.column_label || t('recycle.docDefault')}</span>
                  <span style={{ display: 'flex', gap: 'var(--gap-sm)' }}>
                    <button className="btn btn-ghost" onClick={() => restoreFile(item.id)}>
                      <Undo2 size={17} /> {t('recycle.restore')}
                    </button>
                    <a className="btn btn-ghost" href={api.downloadUrl(item.id)} onClick={(e) => handleSaveAs(e, item)}>
                      {t('recycle.saveAs')}
                    </a>
                  </span>
                </div>
                <strong className="recycle-card__name">{item.original_filename}</strong>
                <div className="recycle-card__meta">
                  {item.contract_name}{PAREN_OPEN}<span className="mono">{item.our_contract_no}</span>{PAREN_CLOSE}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <footer className="dash-foot">
        <button type="button" className="btn btn-ghost" onClick={load}>
          <RefreshCw size={17} /> {t('recycle.refresh')}
        </button>
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => setConfirmEmpty(true)}
          disabled={!bin || (bin.items.length === 0 && contracts.length === 0)}
        >
          <Trash2 size={17} /> {t('recycle.emptyRecycle')}
        </button>
      </footer>

      {confirmEmpty && (
        <ConfirmDialog
          title={t('recycle.emptyConfirmTitle')}
          body={
            <>
              {t('recycle.emptyConfirmBody1')}<span className="mono">{contracts.length}</span>{t('recycle.emptyConfirmBody2')}
              <span className="mono">{bin ? bin.items.length : 0}</span>{t('recycle.emptyConfirmBody3')}
            </>
          }
          confirmLabel={t('recycle.emptyRecycle')}
          danger
          onConfirm={emptyRecycle}
          onCancel={() => setConfirmEmpty(false)}
        />
      )}
    </div>
  )
}
