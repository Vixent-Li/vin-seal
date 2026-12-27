'use client'
import { useRef, useState, type ChangeEvent, type DragEvent } from 'react'

import { api, type DocGroup } from '@/lib/api'
import { useT } from '@/lib/i18n'
import ConfirmDialog from '@/components/ConfirmDialog'
import FilePill from '@/components/FilePill'

interface DocMatrixProps {
  contractId: number
  docGroups: DocGroup[]
  onChanged: () => void
}

/** 动态单据矩阵：全局表头累加制（ADR-005）+ 单元格文件胶囊槽（点选/拖拽）。 */
export default function DocMatrix({ contractId, docGroups, onChanged }: DocMatrixProps) {
  const t = useT()
  const [dragKey, setDragKey] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [newLabel, setNewLabel] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [confirmRemove, setConfirmRemove] = useState<DocGroup | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const targetColumnRef = useRef<string | null>(null)

  const upload = async (columnKey: string, files: File[]) => {
    if (!files.length) return
    setMessage(null)
    try {
      await api.uploadFiles(contractId, columnKey, files)
      onChanged()
    } catch (e) {
      setMessage((e as Error).message)
    }
  }

  const openPicker = (columnKey: string) => {
    targetColumnRef.current = columnKey
    fileInputRef.current?.click()
  }

  const onFilePicked = (event: ChangeEvent<HTMLInputElement>) => {
    const columnKey = targetColumnRef.current
    const files = Array.from(event.target.files ?? [])
    event.target.value = '' // 允许重复选择同一文件
    if (columnKey && files.length) void upload(columnKey, files)
  }

  const onDrop = (event: DragEvent<HTMLDivElement>, columnKey: string) => {
    event.preventDefault()
    setDragKey(null)
    void upload(columnKey, Array.from(event.dataTransfer.files))
  }

  const removeColumn = async (group: DocGroup) => {
    const count = group.files.length
    const hint = count > 0 ? t('doc.removeBlocked', { label: group.label, count }) : null
    if (hint) {
      setMessage(hint)
      return
    }
    setConfirmRemove(group)
  }

  const confirmRemoveColumn = async () => {
    const group = confirmRemove
    if (!group) return
    setConfirmRemove(null)
    try {
      await api.deleteDocColumn(group.column_key)
      setMessage(null)
      onChanged()
    } catch (e) {
      setMessage((e as Error).message)
    }
  }

  /** 批量新增单据类型：支持 、，,;； 空格 分隔一次创建多个（不用一个个新增）。 */
  const addColumn = async () => {
    const labels = newLabel
      .split(/[、，,;；\s]+/) // i18n-exempt 批量分隔符正则（非用户可见文案）
      .map((s) => s.trim())
      .filter(Boolean)
    if (!labels.length) return
    try {
      for (const label of labels) {
        await api.createDocColumn(label)
      }
      setNewLabel('')
      setAdding(false)
      setMessage(null)
      onChanged()
    } catch (e) {
      setMessage((e as Error).message)
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-md)', marginBottom: 'var(--gap-md)' }}>
        <button type="button" className="btn btn-ghost" onClick={() => setAdding(true)}>
          {t('doc.addType')}
        </button>
        <span className="form-field__hint">{t('doc.globalHint')}</span>
      </div>

      {message && <div className="form-field__hint--warn" style={{ marginBottom: 'var(--gap-md)' }}>{message}</div>}

      <div className="doc-matrix">
        {docGroups.map((group) => (
          <div key={group.column_key} className="doc-column-card">
            <div className="doc-column-card__header">
              <span className="doc-column-card__title">{group.label}</span>
              <span className="doc-column-card__count mono">{group.files.length}</span>
              {!group.is_default && (
                <button
                  type="button"
                  className="doc-column-card__remove"
                  title={t('doc.removeTypeTip')}
                  onClick={() => void removeColumn(group)}
                >
                  ×
                </button>
              )}
            </div>

            <div
              className={dragKey === group.column_key ? 'upload-slot upload-slot--dragover' : 'upload-slot'}
              tabIndex={0}
              role="button"
              aria-label={t('doc.uploadAria', { label: group.label })}
              onClick={() => openPicker(group.column_key)}
              onDragOver={(event) => {
                event.preventDefault()
                setDragKey(group.column_key)
              }}
              onDragLeave={() => setDragKey(null)}
              onDrop={(event) => onDrop(event, group.column_key)}
            >
              <div className="upload-slot__hint">{t('doc.uploadHint')}</div>
            </div>

            {group.files.map((file) => (
              <FilePill key={file.id} file={file} onChanged={onChanged} />
            ))}
          </div>
        ))}
      </div>

      <input ref={fileInputRef} type="file" multiple style={{ display: 'none' }} onChange={onFilePicked} />

      {adding && (
        <>
          <div className="modal-overlay" onClick={() => setAdding(false)} />
          <div
            className="modal-card"
            style={{
              position: 'fixed',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              zIndex: 120,
              width: 'min(420px, 92vw)',
              padding: 'var(--gap-xl)',
            }}
          >
            <h3 style={{ marginTop: 0 }}>{t('doc.addDialogTitle')}</h3>
            <div className="dialog-form">
              <input
                className="input"
                autoFocus
                placeholder={t('doc.addPlaceholder')}
                value={newLabel}
                onChange={(event) => setNewLabel(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void addColumn()
                }}
              />
              <div className="form-field__hint">{t('doc.addHint')}</div>
              <div style={{ display: 'flex', gap: 'var(--gap-md)', justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-ghost" onClick={() => setAdding(false)}>
                  {t('doc.cancel')}
                </button>
                <button type="button" className="btn btn-primary" onClick={() => void addColumn()}>
                  {t('doc.save')}
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {confirmRemove && (
        <ConfirmDialog
          title={t('doc.removeConfirmTitle', { label: confirmRemove.label })}
          body={t('doc.removeConfirmBody')}
          confirmLabel={t('doc.removeConfirmOk')}
          danger
          onConfirm={() => void confirmRemoveColumn()}
          onCancel={() => setConfirmRemove(null)}
        />
      )}
    </div>
  )
}
