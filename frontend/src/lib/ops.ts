/** 操作结果统一文案（设置页 / 系统菜单调用），全部走词库 */
import { translate } from './i18n'
import { native, type ExportResult } from './bridge'

export function formatExportResult(res: ExportResult): string {
  if (res.cancelled) return translate('ops.exportCancelled')
  if (res.ok === false) return translate('ops.exportFailed', { message: res.error ?? translate('ops.unknownError') })
  const c = res.counts ?? {}
  return translate('ops.exportDone', {
    contracts: c.contracts ?? 0,
    items: c.contract_items ?? 0,
    files: res.attachments?.files_copied ?? 0,
    dir: res.dest_dir ?? '',
  })
}

export async function runExportFlow(): Promise<string> {
  try {
    return formatExportResult(await native.exportPackage())
  } catch (e) {
    return translate('ops.exportFailed', { message: (e as Error).message })
  }
}

export async function runOpenArchiveFlow(): Promise<string> {
  try {
    const res = await native.openArchiveDir()
    return res.ok ? '' : translate('ops.openArchiveFailed', { message: res.error ?? translate('ops.unknownError') })
  } catch (e) {
    return translate('ops.openArchiveFailed', { message: (e as Error).message })
  }
}
