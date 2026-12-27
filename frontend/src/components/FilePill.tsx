'use client'
import { useState, type MouseEvent } from 'react'

import ConfirmDialog from '@/components/ConfirmDialog'
import InfoDialog from '@/components/InfoDialog'
import { api, fmtSize, type AttachmentFile } from '@/lib/api'
import { isDesktop, native } from '@/lib/bridge'
import { useT } from '@/lib/i18n'

interface FilePillProps {
  file: AttachmentFile
  onChanged: () => void
}

const ICON_BY_EXT: Record<string, string> = {
  pdf: 'PDF',
  doc: 'DOC',
  docx: 'DOC',
  xls: 'XLS',
  xlsx: 'XLS',
  csv: 'CSV',
  png: 'IMG',
  jpg: 'IMG',
  jpeg: 'IMG',
  webp: 'IMG',
  bmp: 'IMG',
  gif: 'IMG',
  zip: 'ZIP',
  rar: 'ZIP',
}

export function fileIconLabel(name: string): string {
  const ext = (name.split('.').pop() ?? '').toLowerCase()
  return ICON_BY_EXT[ext] ?? (ext.slice(0, 3).toUpperCase() || 'FILE')
}

/** 单元格文件胶囊：另存为 / 删除两大操作（删除走三级状态机入回收站）。 */
export default function FilePill({ file, onChanged }: FilePillProps) {
  const t = useT()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const doDelete = async () => {
    setConfirmOpen(false)
    try {
      await api.deleteAttachment(file.id)
      onChanged()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  /** 另存为：桌面态走原生保存对话框（SAVE_DIALOG）复制副本；浏览器态走浏览器下载。 */
  const handleSaveAs = async (e: MouseEvent<HTMLAnchorElement>) => {
    if (!isDesktop()) return // 浏览器态：保持 <a> 原生下载
    e.preventDefault()
    try {
      const res = await native.saveAttachment(file.id)
      if (res === 'download') {
        // 降级：以 <a download> 触发浏览器下载
        const link = document.createElement('a')
        link.href = api.downloadUrl(file.id)
        link.download = file.original_filename
        document.body.appendChild(link)
        link.click()
        link.remove()
        return
      }
      if (res.cancelled) return
      if (!res.ok) setError(res.error ?? t('file.saveFailed'))
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <div className="file-pill" title={file.original_filename}>
      <span className="file-pill__icon">{fileIconLabel(file.original_filename)}</span>
      <span className="file-pill__name">{file.original_filename}</span>
      <span className="file-pill__count mono">{fmtSize(file.file_size)}</span>
      <span className="file-pill__actions">
        <a className="btn btn-ghost" style={{ padding: '0 var(--gap-sm)' }} href={api.downloadUrl(file.id)} onClick={handleSaveAs}>
          {t('file.saveAs')}
        </a>
        <button type="button" className="btn btn-danger" style={{ padding: '0 var(--gap-sm)' }} onClick={() => setConfirmOpen(true)}>
          {t('file.delete')}
        </button>
      </span>

      {confirmOpen && (
        <ConfirmDialog
          title={t('file.deleteTitle')}
          body={t('file.deleteConfirm', { name: file.original_filename })}
          confirmLabel={t('file.delete')}
          danger
          onConfirm={() => void doDelete()}
          onCancel={() => setConfirmOpen(false)}
        />
      )}
      {error && (
        <InfoDialog title={t('file.saveFailed')} onClose={() => setError(null)}>
          <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{error}</p>
        </InfoDialog>
      )}
    </div>
  )
}
