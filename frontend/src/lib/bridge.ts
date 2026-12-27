/** PyWebView 原生交互桥（双模式：桌面壳直调 + 浏览器降级 REST，Phase 6 式）
 *
 * 桌面态走 `window.pywebview.api`（backend/desktop.py NativeBridge）：
 * 原生 SAVE_DIALOG / FOLDER_DIALOG、explorer.exe、附件另存为（预览裁撤后唯一取回通道）。
 * 非桌面态自动降级 REST（backend/routes/system.py 同名能力，附件另存为降级为浏览器下载）。
 */
import { translate } from './i18n'

export interface SystemInfo {
  app: string
  version: string
  encrypted: boolean
  cipher: string
  data_dir?: string
  db_path?: string
  archive_dir?: string
  default_export_dir?: string
}

export interface ExportResult {
  ok?: boolean
  cancelled?: boolean
  error?: string
  dest_dir?: string
  db_path?: string
  integrity?: string
  counts?: Record<string, number>
  attachments?: { files_copied: number; files_missing: number; contracts: number }
}

export interface ActionResult {
  ok: boolean
  path?: string
  saved_path?: string
  cancelled?: boolean
  error?: string
}

export interface EnvReport {
  text?: string
  webview2: { ok: boolean; version?: string | null; hint?: string; bootstrapper?: string | null }
}

interface PywebviewApi {
  app_info(): Promise<SystemInfo>
  open_archive_dir(): Promise<ActionResult>
  pick_save_path(default_name: string): Promise<string | null>
  pick_folder(title?: string): Promise<string | null>
  save_attachment(attachment_id: number): Promise<ActionResult>
  export_package(dest_dir?: string | null): Promise<ExportResult>
  env_report(): Promise<EnvReport>
  hide_to_tray(): Promise<{ ok: boolean; error?: string }>
  exit_app(): Promise<{ ok: boolean }>
}

declare global {
  interface Window {
    pywebview?: { api: PywebviewApi }
  }
}

export function isDesktop(): boolean {
  return typeof window !== 'undefined' && !!window.pywebview?.api
}

async function rest<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch('/api/system' + path, init)
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) throw new Error((data as { error?: string }).error ?? translate('api.requestFailed', { code: resp.status }))
  return data as T
}

export const native = {
  /** 导出明文数据库 + 附件归档包（桌面态原生 FOLDER_DIALOG 选目标；非桌面态用后端默认目录）。 */
  async exportPackage(): Promise<ExportResult> {
    const api = window.pywebview?.api
    if (api) {
      const dest = await api.pick_folder(translate('bridge.pickExportDir'))
      if (!dest) return { cancelled: true }
      return api.export_package(dest)
    }
    return rest<ExportResult>('/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
  },

  /** 打开底层物理存档目录（explorer.exe → data/.archive_purged/）。 */
  async openArchiveDir(): Promise<ActionResult> {
    const api = window.pywebview?.api
    if (api) return api.open_archive_dir()
    return rest<ActionResult>('/open-archive', { method: 'POST' })
  },

  /** 附件另存为（桌面态原生保存对话框 + 复制；非桌面态返回 'download' 走浏览器下载）。 */
  async saveAttachment(attachmentId: number): Promise<ActionResult | 'download'> {
    const api = window.pywebview?.api
    if (api) return api.save_attachment(attachmentId)
    return 'download'
  },

  /** 运行环境自检（WebView2）。 */
  async envReport(): Promise<EnvReport> {
    const api = window.pywebview?.api
    if (api) return api.env_report()
    return rest<EnvReport>('/env')
  },

  /** 最小化到任务栏托盘（关闭行为 = tray 时调用；托盘图标可唤回）。 */
  async hideToTray(): Promise<{ ok: boolean; error?: string }> {
    const api = window.pywebview?.api
    if (api) return api.hide_to_tray()
    return { ok: false, error: 'desktop only' }
  },

  /** 退出应用（桌面态触发窗口关闭）。 */
  async exitApp(): Promise<void> {
    const api = window.pywebview?.api
    if (api) await api.exit_app()
  },
}
