/** 微章 REST API 封装（类型安全，FastAPI 21 接口契约；2026-12-28 预览接口已裁撤） */
import { translate } from './i18n'

export interface Contract {
  id: number
  our_contract_no: string
  party_contract_no: string | null
  contract_name: string
  counterparty_name: string
  sign_date: string
  total_amount: number
  paid_amount: number
  unpaid_amount: number
  is_invoiced: number
  invoice_numbers: string | null
  our_owner: string
  party_owner: string | null
  remarks: string | null
  status: 'active' | 'deleted' | 'purged'
  created_at: string
  updated_at: string
}

export interface ContractItem {
  id?: number
  sort_order: number
  item_name: string
  spec_model: string | null
  unit: string | null
  quantity: number
  unit_price: number
  subtotal: number
}

export interface AttachmentFile {
  id: number
  contract_id: number
  column_key: string
  original_filename: string
  file_size: number
  created_at: string
}

export interface DocGroup {
  column_key: string
  label: string
  is_default: number
  files: AttachmentFile[]
}

export interface ContractDetail {
  contract: Contract
  items: ContractItem[]
  doc_groups: DocGroup[]
}

export interface DocColumn {
  id: number
  column_key: string
  label: string
  sort_order: number
  is_default: number
  active_count?: number
  deleted_count?: number
}

export interface ContractPayload {
  our_contract_no: string
  party_contract_no: string
  contract_name: string
  counterparty_name: string
  sign_date: string
  total_amount: number
  paid_amount: number
  unpaid_amount: number
  is_invoiced: number
  invoice_numbers: string[]
  our_owner: string
  party_owner: string
  remarks: string
}

export interface ItemPayload {
  item_name: string
  spec_model: string
  unit: string
  quantity: number
  unit_price: number
}

export interface OwnersDict {
  our_owners: string[]
  party_owners: string[]
  counterparty_names: string[]
}

export interface Preferences {
  ui?: {
    theme?: 'light' | 'dark'
    accent?: 'cinnabar' | 'amber' | 'jade' | 'indigo' | 'rosewood' | 'slate'
    fontScale?: number
    timezone?: string
    sidebarWidth?: number
    sidebarCollapsed?: boolean
    closeBehavior?: 'ask' | 'tray' | 'quit'
    autoUpdate?: boolean
  }
  form_defaults?: { counterparty_name?: string; our_owner?: string; party_owner?: string }
}

/** 自动更新（GitHub Releases 通道 A，docs/update-design.md） */
export interface UpdateInfo {
  frozen: boolean
  current: string
  latest: string
  has_update: boolean
  zip_name: string
  zip_ready: boolean
  notes: string
  page_url: string
  published_at: string
}

export interface UpdateState {
  phase: 'idle' | 'downloading' | 'verifying' | 'ready' | 'applying' | 'error'
  received: number
  total: number
  message: string
  latest: string
}

export interface RecycleFileItem extends AttachmentFile {
  our_contract_no: string
  contract_name: string
  column_label: string | null
  updated_at: string
}

export interface RecycleBin {
  items: RecycleFileItem[]
  total: number
  contract_total: number
}

export interface ContractListResult {
  items: Contract[]
  total: number
  page: number
  page_size: number
}

const BASE = '/api'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(BASE + path, init)
  const text = await resp.text()
  let data: unknown = {}
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = { error: text.slice(0, 200) }
    }
  }
  if (!resp.ok) {
    const message = (data as { error?: string }).error ?? translate('api.requestFailed', { code: resp.status })
    throw new Error(message)
  }
  return data as T
}

function jsonInit(method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }
}

export const api = {
  listContracts(query: string, status: 'active' | 'deleted' | 'purged' = 'active'): Promise<ContractListResult> {
    const q = encodeURIComponent(query)
    return request(`/contracts?q=${q}&status=${status}&page_size=all`)
  },
  getContract(id: number): Promise<ContractDetail> {
    return request(`/contracts/${id}`)
  },
  deleteContract(id: number): Promise<{ id: number; status: string; attachments_recycled: number }> {
    return request(`/contracts/${id}`, { method: 'DELETE' })
  },
  restoreContract(id: number): Promise<{ id: number; status: string; attachments_restored: number }> {
    return request(`/contracts/${id}/restore`, { method: 'POST' })
  },
  getRecycleBin(): Promise<RecycleBin> {
    return request('/recycle-bin')
  },
  restoreAttachment(id: number): Promise<{ id: number; status: string }> {
    return request(`/attachments/${id}/restore`, { method: 'POST' })
  },
  emptyRecycleBin(): Promise<{ purged: number }> {
    return request('/recycle-bin/empty', { method: 'POST' })
  },
  downloadUrl(attachmentId: number): string {
    return `${BASE}/attachments/${attachmentId}/download`
  },
  createDocColumn(label: string): Promise<DocColumn> {
    return request('/doc-columns', jsonInit('POST', { label }))
  },
  deleteDocColumn(columnKey: string): Promise<{ column_key: string; deleted: boolean }> {
    return request(`/doc-columns/${encodeURIComponent(columnKey)}`, { method: 'DELETE' })
  },
  createContract(payload: ContractPayload): Promise<{ id: number }> {
    return request('/contracts', jsonInit('POST', payload))
  },
  updateContract(id: number, payload: ContractPayload): Promise<{ id: number; updated: boolean }> {
    return request(`/contracts/${id}`, jsonInit('PUT', payload))
  },
  saveItems(contractId: number, items: ItemPayload[]): Promise<{ count: number; total: number }> {
    return request(`/contracts/${contractId}/items`, jsonInit('PUT', { items }))
  },
  syncTotal(contractId: number): Promise<{ id: number; total_amount: number; unpaid_amount: number }> {
    return request(`/contracts/${contractId}/sync-total`, { method: 'POST' })
  },
  getOwners(): Promise<OwnersDict> {
    return request('/contracts/owners')
  },
  getPreferences(): Promise<{ prefs: Preferences }> {
    return request('/system/preferences')
  },
  savePreferences(prefs: Preferences): Promise<{ prefs: Preferences }> {
    return request('/system/preferences', jsonInit('PUT', prefs))
  },
  listDocColumns(): Promise<{ items: DocColumn[] }> {
    return request('/doc-columns')
  },
  uploadFiles(contractId: number, columnKey: string, files: File[]): Promise<{ ids: number[]; count: number }> {
    const form = new FormData()
    form.append('column_key', columnKey)
    for (const file of files) {
      form.append('files', file, file.name)
    }
    return request(`/contracts/${contractId}/attachments`, { method: 'POST', body: form })
  },
  deleteAttachment(id: number): Promise<{ id: number; status: string }> {
    return request(`/attachments/${id}`, { method: 'DELETE' })
  },
  // ---------- 自动更新（通道 A：check → download+校验 → apply+退出） ----------
  checkUpdate(): Promise<UpdateInfo> {
    return request('/update/check')
  },
  startUpdateDownload(): Promise<{ started: boolean; phase?: string }> {
    return request('/update/download', jsonInit('POST'))
  },
  getUpdateState(): Promise<UpdateState> {
    return request('/update/state')
  },
  applyUpdate(): Promise<{ ok: boolean; script: string; log: string }> {
    return request('/update/apply', jsonInit('POST'))
  },
  // ---------- 解密口令（默认口令检测 / 变更） ----------
  getSystemInfo(): Promise<{ passphrase_is_default?: boolean; version?: string; cipher?: string }> {
    return request('/system/info')
  },
  changePassphrase(oldPassword: string, newPassword: string): Promise<{ changed: boolean; is_default: boolean }> {
    return request('/system/passphrase', jsonInit('POST', { old_password: oldPassword, new_password: newPassword }))
  },
}

export function fmtAmount(value: number): string {
  return value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}
