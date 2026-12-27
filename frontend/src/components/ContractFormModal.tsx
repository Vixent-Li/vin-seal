'use client'

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'

import { api, fmtAmount, type ContractPayload, type Preferences } from '@/lib/api'
import { useT } from '@/lib/i18n'
import DatePicker from '@/components/DatePicker'
import HistoryInput from '@/components/HistoryInput'
import ItemsEditor, { type ItemRow, emptyRow, meaningfulRows, rowsTotal } from '@/components/ItemsEditor'
import TagInput from '@/components/TagInput'

type FormDefaults = NonNullable<Preferences['form_defaults']>

interface ContractFormModalProps {
  /** null = 新建合同 */
  contractId: number | null
  /** 「打钩」记忆的表单默认预填 */
  formDefaults?: FormDefaults
  onDefaultsChange: (defaults: FormDefaults) => void
  onClose: () => void
  onSaved: (id: number) => void
}

interface FormState {
  our_contract_no: string
  party_contract_no: string
  contract_name: string
  counterparty_name: string
  sign_date: string
  total_amount: string
  paid_amount: string
  unpaid_amount: string
  unpaid_manual: boolean
  is_invoiced: 0 | 1
  invoice_numbers: string[]
  our_owner: string
  party_owner: string
  remarks: string
}

function initialForm(): FormState {
  return {
    our_contract_no: '',
    party_contract_no: '',
    contract_name: '',
    counterparty_name: '',
    sign_date: new Date().toISOString().slice(0, 10),
    total_amount: '',
    paid_amount: '0',
    unpaid_amount: '',
    unpaid_manual: false,
    is_invoiced: 0,
    invoice_numbers: [],
    our_owner: '',
    party_owner: '',
    remarks: '',
  }
}

function toNumber(raw: string): number {
  const value = Number(String(raw).replace(/,/g, '').trim())
  return Number.isFinite(value) ? value : 0
}

function parseInvoiceTags(raw: string | null): string[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}

/** 根元素 zoom（字号档位缩放）：面板宽度按渲染像素折算。 */
function rootZoom(): number {
  const z = Number(getComputedStyle(document.documentElement).zoom)
  return Number.isFinite(z) && z > 0 ? z : 1
}

const WIDTH_KEY = 'vin-seal-form-modal-width'
const draftKey = (contractId: number | null) => `vin-seal-form-draft:${contractId ?? 'new'}`

function loadDraft(contractId: number | null): { form: FormState; rows: ItemRow[]; savedAt?: string } | null {
  try {
    const raw = sessionStorage.getItem(draftKey(contractId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as { form?: FormState; rows?: ItemRow[]; savedAt?: string }
    if (!parsed.form) return null
    return { form: parsed.form, rows: Array.isArray(parsed.rows) && parsed.rows.length ? parsed.rows : [emptyRow()], savedAt: parsed.savedAt }
  } catch {
    return null
  }
}

function clearDraft(contractId: number | null) {
  try {
    sessionStorage.removeItem(draftKey(contractId))
  } catch {
    // 忽略
  }
}

function formatTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/** 合同新建/编辑模态框：大块退出区（hover 柔光提示）+ 左右缘拖拽调宽 + 草稿自动暂存防误操作丢失。 */
export default function ContractFormModal({ contractId, formDefaults, onDefaultsChange, onClose, onSaved }: ContractFormModalProps) {
  const t = useT()
  const isEdit = contractId !== null
  const [form, setForm] = useState<FormState>(initialForm)
  const [rows, setRows] = useState<ItemRow[]>([emptyRow()])
  const [owners, setOwners] = useState<{ our: string[]; party: string[]; counterparties: string[] }>({
    our: [],
    party: [],
    counterparties: [],
  })
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [draftNote, setDraftNote] = useState<string | null>(null)
  const [closing, setClosing] = useState(false)
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem(WIDTH_KEY))
    const min = Math.min(720, window.innerWidth - 80)
    const max = window.innerWidth - 64
    return Number.isFinite(saved) && saved > 0 ? Math.min(max, Math.max(min, saved)) : Math.min(1080, window.innerWidth - 160)
  })
  const widthRef = useRef(width)
  widthRef.current = width

  const hydratedRef = useRef(false)
  const restoredRef = useRef(false)

  useEffect(() => {
    api
      .getOwners()
      .then((res) =>
        setOwners({
          our: res.our_owners,
          party: res.party_owners,
          counterparties: res.counterparty_names,
        }),
      )
      .catch(() => setOwners({ our: [], party: [], counterparties: [] }))
  }, [])

  /** 编辑模式：从 API 载入合同与货物明细。 */
  const loadFromApi = useCallback(() => {
    if (contractId === null) return
    api
      .getContract(contractId)
      .then((detail) => {
        const c = detail.contract
        setForm({
          our_contract_no: c.our_contract_no,
          party_contract_no: c.party_contract_no ?? '',
          contract_name: c.contract_name,
          counterparty_name: c.counterparty_name,
          sign_date: c.sign_date,
          total_amount: String(c.total_amount),
          paid_amount: String(c.paid_amount),
          unpaid_amount: String(c.unpaid_amount),
          unpaid_manual: false,
          is_invoiced: c.is_invoiced ? 1 : 0,
          invoice_numbers: parseInvoiceTags(c.invoice_numbers),
          our_owner: c.our_owner,
          party_owner: c.party_owner ?? '',
          remarks: c.remarks ?? '',
        })
        setRows(
          detail.items.length
            ? detail.items.map((item) => ({
                key: Math.random().toString(36).slice(2),
                item_name: item.item_name,
                spec_model: item.spec_model ?? '',
                unit: item.unit ?? '',
                quantity: String(item.quantity),
                unit_price: String(item.unit_price),
              }))
            : [emptyRow()],
        )
      })
      .catch((e: Error) => setError(e.message))
  }, [contractId])

  // 挂载：优先恢复草稿（防误操作丢失），无草稿才走默认预填 / API 载入
  useEffect(() => {
    const draft = loadDraft(contractId)
    if (draft) {
      setForm({ ...initialForm(), ...draft.form })
      setRows(draft.rows)
      restoredRef.current = true
      setDraftNote(
        draft.savedAt
          ? t('form.draftRestoredAt', { time: formatTime(draft.savedAt) })
          : t('form.draftRestored'),
      )
    } else if (contractId !== null) {
      loadFromApi()
    }
    hydratedRef.current = true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 新建模式：应用「打钩」记忆的默认预填（草稿存在时草稿优先）
  useEffect(() => {
    if (contractId !== null || restoredRef.current || !formDefaults) return
    setForm((prev) => ({
      ...prev,
      counterparty_name: formDefaults.counterparty_name ?? prev.counterparty_name,
      our_owner: formDefaults.our_owner ?? prev.our_owner,
      party_owner: formDefaults.party_owner ?? prev.party_owner,
    }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contractId, formDefaults])

  // 草稿自动暂存（防误操作丢失数据）
  useEffect(() => {
    if (!hydratedRef.current) return
    const timer = window.setTimeout(() => {
      try {
        sessionStorage.setItem(
          draftKey(contractId),
          JSON.stringify({ form, rows, savedAt: new Date().toISOString() }),
        )
      } catch {
        // 忽略
      }
    }, 400)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, rows])

  // 欠款智能联动：未手动修改时实时 = 合同金额 - 已付金额
  useEffect(() => {
    if (form.unpaid_manual) return
    const computed = Math.round((toNumber(form.total_amount) - toNumber(form.paid_amount)) * 100) / 100
    setForm((prev) => (prev.unpaid_amount === String(computed) ? prev : { ...prev, unpaid_amount: String(computed) }))
  }, [form.total_amount, form.paid_amount, form.unpaid_manual, form.unpaid_amount])

  const itemsTotal = useMemo(() => rowsTotal(rows), [rows])

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  const buildPayload = useCallback((): ContractPayload => {
    return {
      our_contract_no: form.our_contract_no.trim(),
      party_contract_no: form.party_contract_no.trim(),
      contract_name: form.contract_name.trim(),
      counterparty_name: form.counterparty_name.trim(),
      sign_date: form.sign_date.trim(),
      total_amount: toNumber(form.total_amount),
      paid_amount: toNumber(form.paid_amount),
      unpaid_amount: toNumber(form.unpaid_amount),
      is_invoiced: form.is_invoiced,
      invoice_numbers: form.invoice_numbers,
      our_owner: form.our_owner.trim(),
      party_owner: form.party_owner.trim(),
      remarks: form.remarks.trim(),
    }
  }, [form])

  const save = async (): Promise<number | null> => {
    const payload = buildPayload()
    for (const [labelKey, value] of [
      ['form.ourContractNo', payload.our_contract_no],
      ['form.contractName', payload.contract_name],
      ['form.counterpartyName', payload.counterparty_name],
      ['form.signDate', payload.sign_date],
      ['form.ourOwner', payload.our_owner],
    ] as const) {
      if (!value) throw new Error(t('form.required', { label: t(labelKey) }))
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.sign_date)) throw new Error(t('form.dateInvalid'))

    let id = contractId
    if (id === null) {
      id = (await api.createContract(payload)).id
    } else {
      await api.updateContract(id, payload)
    }
    await api.saveItems(
      id,
      meaningfulRows(rows).map((row) => ({
        item_name: row.item_name.trim(),
        spec_model: row.spec_model.trim(),
        unit: row.unit.trim(),
        quantity: Number(row.quantity) || 0,
        unit_price: Number(row.unit_price) || 0,
      })),
    )
    return id
  }

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const id = await save()
      if (id !== null) {
        clearDraft(contractId)
        onSaved(id)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  /** 【同步至合同金额】：回填主表单并触发保存/重算 */
  const onSyncTotal = async (total: number) => {
    setForm((prev) => ({ ...prev, total_amount: String(total), unpaid_manual: false }))
    if (contractId === null) {
      setError(null)
      return
    }
    setSaving(true)
    setError(null)
    try {
      await save()
      const synced = await api.syncTotal(contractId)
      setForm((prev) => ({
        ...prev,
        total_amount: String(synced.total_amount),
        unpaid_amount: String(synced.unpaid_amount),
        unpaid_manual: false,
      }))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  /** 放弃草稿：清缓存并回到初始（编辑模式重新载入服务端数据）。 */
  const discardDraft = () => {
    clearDraft(contractId)
    restoredRef.current = false
    setDraftNote(null)
    setError(null)
    if (contractId !== null) {
      loadFromApi()
    } else {
      const base = initialForm()
      setForm({
        ...base,
        counterparty_name: formDefaults?.counterparty_name ?? base.counterparty_name,
        our_owner: formDefaults?.our_owner ?? base.our_owner,
        party_owner: formDefaults?.party_owner ?? base.party_owner,
      })
      setRows([emptyRow()])
    }
  }

  /** 退出模态框（草稿已自动暂存，不丢数据）。 */
  const requestClose = () => {
    if (closing) return
    setClosing(true)
    window.setTimeout(() => onClose(), 160)
  }

  // Esc 退出（同样保留草稿）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing])

  /** 左右缘拖拽对称调宽（渲染像素口径，自动折算根 zoom）。 */
  const onResizeStart = (side: 'l' | 'r') => (e: ReactMouseEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const startW = widthRef.current
    const min = Math.min(720, window.innerWidth - 80)
    const max = window.innerWidth - 64
    const onMove = (ev: MouseEvent) => {
      const delta = (ev.clientX - startX) * (side === 'r' ? 2 : -2)
      setWidth(Math.min(max, Math.max(min, startW + delta)))
    }
    const onUp = () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      try {
        localStorage.setItem(WIDTH_KEY, String(widthRef.current))
      } catch {
        // 忽略
      }
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  return (
    <div className={closing ? 'modal-stage modal-stage--closing' : 'modal-stage'} role="dialog" aria-modal="true">
      {/* 大块退出区：hover 模糊提亮，点击即离开（草稿自动暂存） */}
      <div className="modal-stage__veil" onClick={requestClose} title={t('form.veilTitle')} />
      <div className="modal-stage__panel" style={{ width: width / rootZoom() }}>
        <div className="modal-resizer modal-resizer--l" onMouseDown={onResizeStart('l')} title={t('form.resizeTitle')} />
        <div className="modal-resizer modal-resizer--r" onMouseDown={onResizeStart('r')} title={t('form.resizeTitle')} />

        <div style={{ padding: 'var(--gap-lg)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 style={{ margin: 0 }}>{isEdit ? t('form.editTitle') : t('form.createTitle')}</h2>
            <button type="button" className="btn btn-ghost" onClick={requestClose}>
              {t('form.close')}
            </button>
          </div>
          <div className="divider" />

          {draftNote && (
            <div className="draft-banner">
              <span>📒 {draftNote}</span>
              <span className="draft-banner__note">{t('form.draftNote')}</span>
              <span className="draft-banner__spacer" />
              <button type="button" className="btn btn-ghost" style={{ minHeight: 32, padding: '0 var(--gap-md)' }} onClick={discardDraft}>
                {t('form.discardDraft')}
              </button>
            </div>
          )}

          <form onSubmit={onSubmit}>
            <div className="form-grid">
              <label className="form-field">
                <span className="form-field__label">{t('form.ourContractNo')} *</span>
                <input className="input mono" value={form.our_contract_no} onChange={(e) => setField('our_contract_no', e.target.value)} />
              </label>
              <label className="form-field">
                <span className="form-field__label">{t('form.partyContractNo')}</span>
                <input className="input mono" value={form.party_contract_no} onChange={(e) => setField('party_contract_no', e.target.value)} />
              </label>
              <label className="form-field">
                <span className="form-field__label">{t('form.contractName')} *</span>
                <input className="input" value={form.contract_name} onChange={(e) => setField('contract_name', e.target.value)} />
              </label>
              <label className="form-field">
                <span className="form-field__label">{t('form.counterpartyName')} *</span>
                <HistoryInput
                  value={form.counterparty_name}
                  onChange={(v) => setField('counterparty_name', v)}
                  options={owners.counterparties}
                  pinned={Boolean(formDefaults?.counterparty_name)}
                  onPin={(p) => {
                    const next: FormDefaults = { ...formDefaults }
                    if (p && form.counterparty_name.trim()) next.counterparty_name = form.counterparty_name.trim()
                    else delete next.counterparty_name
                    onDefaultsChange(next)
                  }}
                  placeholder={t('form.counterpartyPlaceholder')}
                />
              </label>
              <label className="form-field">
                <span className="form-field__label">{t('form.signDate')} *</span>
                <DatePicker value={form.sign_date} onChange={(v) => setField('sign_date', v)} />
              </label>
              <label className="form-field">
                <span className="form-field__label">{t('form.ourOwner')} *</span>
                <HistoryInput
                  value={form.our_owner}
                  onChange={(v) => setField('our_owner', v)}
                  options={owners.our}
                  pinned={Boolean(formDefaults?.our_owner)}
                  onPin={(p) => {
                    const next: FormDefaults = { ...formDefaults }
                    if (p && form.our_owner.trim()) next.our_owner = form.our_owner.trim()
                    else delete next.our_owner
                    onDefaultsChange(next)
                  }}
                  placeholder={t('form.ownerPlaceholder')}
                />
              </label>

              <label className="form-field">
                <span className="form-field__label">{t('form.totalAmount')}</span>
                <input className="input mono" inputMode="decimal" value={form.total_amount} onChange={(e) => setField('total_amount', e.target.value)} />
              </label>
              <label className="form-field">
                <span className="form-field__label">{t('form.paidAmount')}</span>
                <input className="input mono" inputMode="decimal" value={form.paid_amount} onChange={(e) => setField('paid_amount', e.target.value)} />
              </label>
              <label className="form-field">
                <span className="form-field__label">
                  {t('form.unpaidAmount')}
                  {form.unpaid_manual && (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ marginLeft: 'var(--gap-sm)', padding: '0 var(--gap-sm)' }}
                      onClick={() => setForm((prev) => ({ ...prev, unpaid_manual: false }))}
                    >
                      {t('form.resetAutoCalc')}
                    </button>
                  )}
                </span>
                <input
                  className="input mono"
                  inputMode="decimal"
                  value={form.unpaid_amount}
                  onChange={(e) => setForm((prev) => ({ ...prev, unpaid_amount: e.target.value, unpaid_manual: true }))}
                />
                {toNumber(form.unpaid_amount) < 0 && (
                  <span className="form-field__hint--warn">{t('form.unpaidNegative')}</span>
                )}
              </label>

              <div className="form-field">
                <span className="form-field__label">{t('form.invoicedStatus')}</span>
                <div className="seg">
                  <button
                    type="button"
                    className={form.is_invoiced === 0 ? 'seg__option seg__option--active' : 'seg__option'}
                    onClick={() => setField('is_invoiced', 0)}
                  >
                    {t('form.notInvoiced')}
                  </button>
                  <button
                    type="button"
                    className={form.is_invoiced === 1 ? 'seg__option seg__option--active' : 'seg__option'}
                    onClick={() => setField('is_invoiced', 1)}
                  >
                    {t('form.invoiced')}
                  </button>
                </div>
              </div>

              {form.is_invoiced === 1 && (
                <div className="form-field form-grid__full">
                  <span className="form-field__label">{t('form.invoiceNumbers')}</span>
                  <TagInput values={form.invoice_numbers} onChange={(tags) => setField('invoice_numbers', tags)} />
                  <span className="form-field__hint">{t('form.invoiceHint')}</span>
                </div>
              )}

              <label className="form-field">
                <span className="form-field__label">{t('form.partyOwner')}</span>
                <HistoryInput
                  value={form.party_owner}
                  onChange={(v) => setField('party_owner', v)}
                  options={owners.party}
                  pinned={Boolean(formDefaults?.party_owner)}
                  onPin={(p) => {
                    const next: FormDefaults = { ...formDefaults }
                    if (p && form.party_owner.trim()) next.party_owner = form.party_owner.trim()
                    else delete next.party_owner
                    onDefaultsChange(next)
                  }}
                  placeholder={t('form.ownerPlaceholder')}
                />
              </label>
              <label className="form-field form-grid__full">
                <span className="form-field__label">{t('form.remarks')}</span>
                <textarea className="textarea" rows={3} value={form.remarks} onChange={(e) => setField('remarks', e.target.value)} />
              </label>
            </div>

            <div className="divider" />
            <h3>{t('form.itemsTitle')}</h3>
            <ItemsEditor rows={rows} onChange={setRows} onSyncTotal={onSyncTotal} />
            <div className="form-field__hint" style={{ marginTop: 'var(--gap-sm)' }}>
              {t('form.itemsHintPrefix')}
              <span className="mono">Enter</span>
              {t('form.itemsHintMid')}
              <span className="mono">{fmtAmount(itemsTotal)}</span>
            </div>

            {error && <div className="form-field__hint--warn" style={{ marginTop: 'var(--gap-md)' }}>{error}</div>}

            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={requestClose}>
                {t('form.cancel')}
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? t('form.saving') : t('form.save')}
              </button>
            </div>
          </form>
        </div>
      </div>
      <div className="modal-stage__hint">{t('form.stageHint')}</div>
    </div>
  )
}
