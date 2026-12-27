'use client'

import { useCallback, useEffect, useState } from 'react'

import { api, fmtAmount, type ContractDetail } from '@/lib/api'
import { translate, useT } from '@/lib/i18n'
import ConfirmDialog from '@/components/ConfirmDialog'
import DocMatrix from '@/components/DocMatrix'
import DrawerShell from '@/components/DrawerShell'
import InfoDialog from '@/components/InfoDialog'

interface ContractDetailDrawerProps {
  contractId: number
  onClose: () => void
  onChanged: () => void
  onEdit: (contractId: number) => void
}

export default function ContractDetailDrawer({ contractId, onClose, onChanged, onEdit }: ContractDetailDrawerProps) {
  const t = useT()
  const [detail, setDetail] = useState<ContractDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [alertState, setAlertState] = useState<{ title: string; body: string } | null>(null)

  const load = useCallback(() => {
    api
      .getContract(contractId)
      .then(setDetail)
      .catch((e: Error) => setError(e.message))
  }, [contractId])

  useEffect(load, [load])

  const handleDelete = () => {
    if (!detail) return
    setConfirmDelete(true)
  }

  /** 确认后执行删除（自绘确认弹窗，替代 window.confirm）。 */
  const performDelete = () => {
    api
      .deleteContract(contractId)
      .then(() => {
        onChanged()
        onClose()
      })
      .catch((e: Error) => setAlertState({ title: t('detail.deleteFailed'), body: e.message }))
  }

  return (
    <>
      <DrawerShell onClose={onClose}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ margin: 0 }}>{detail ? detail.contract.contract_name : t('detail.title')}</h2>
          <button className="btn btn-ghost" onClick={onClose}>
            {t('dialog.close')}
          </button>
        </div>
        <div className="divider" />

        {error && <div className="empty-hint">{t('detail.loadFailed', { message: error })}</div>}
        {!detail && !error && <div className="empty-hint">{t('detail.loading')}</div>}

        {detail && (
          <>
            <section style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 'var(--gap-md)' }}>
              <Field label={t('detail.ourContractNo')} value={detail.contract.our_contract_no} mono />
              <Field label={t('detail.partyContractNo')} value={detail.contract.party_contract_no || '—'} mono />
              <Field label={t('detail.counterpartyName')} value={detail.contract.counterparty_name} />
              <Field label={t('detail.signDate')} value={detail.contract.sign_date} mono />
              <Field label={t('detail.totalAmount')} value={fmtAmount(detail.contract.total_amount)} mono />
              <Field label={t('detail.paidAmount')} value={fmtAmount(detail.contract.paid_amount)} mono />
              <Field label={t('detail.unpaidAmount')} value={fmtAmount(detail.contract.unpaid_amount)} mono warn={detail.contract.unpaid_amount < 0} />
              <Field label={t('detail.invoiceStatus')} value={detail.contract.is_invoiced ? t('detail.invoiced') : t('detail.notInvoiced')} />
              <Field label={t('detail.invoiceNumbers')} value={invoiceText(detail.contract.invoice_numbers)} mono />
              <Field label={t('detail.ourOwner')} value={detail.contract.our_owner} />
              <Field label={t('detail.partyOwner')} value={detail.contract.party_owner || '—'} />
              <Field label={t('detail.remarks')} value={detail.contract.remarks || '—'} />
            </section>

            <div className="divider" />
            <h3>{t('detail.itemsTitle')}</h3>
            {detail.items.length === 0 ? (
              <div className="empty-hint">{t('detail.itemsEmpty')}</div>
            ) : (
              <table className="table">
                <colgroup>
                  <col style={{ width: '6%' }} />
                  <col style={{ width: '25%' }} />
                  <col style={{ width: '19%' }} />
                  <col style={{ width: '8%' }} />
                  <col style={{ width: '10%' }} />
                  <col style={{ width: '16%' }} />
                  <col style={{ width: '16%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th className="col-c mono">{t('detail.colIndex')}</th>
                    <th className="col-l">{t('detail.colItemName')}</th>
                    <th className="col-l">{t('detail.colSpec')}</th>
                    <th className="col-c">{t('detail.colUnit')}</th>
                    <th className="col-r mono">{t('detail.colQuantity')}</th>
                    <th className="col-r mono">{t('detail.colUnitPrice')}</th>
                    <th className="col-r mono">{t('detail.colSubtotal')}</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.items.map((item, index) => (
                    <tr key={item.id ?? index}>
                      <td className="col-c mono">{index + 1}</td>
                      <td className="col-l">{item.item_name}</td>
                      <td className="col-l">{item.spec_model || '—'}</td>
                      <td className="col-c">{item.unit || '—'}</td>
                      <td className="col-r mono">{item.quantity}</td>
                      <td className="col-r mono">{fmtAmount(item.unit_price)}</td>
                      <td className="col-r mono">{fmtAmount(item.subtotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <div className="divider" />
            <h3>{t('detail.docsTitle')}</h3>
            <DocMatrix
              contractId={contractId}
              docGroups={detail.doc_groups}
              onChanged={() => {
                load()
                onChanged()
              }}
            />

            <div className="divider" />
            <div style={{ display: 'flex', gap: 'var(--gap-md)' }}>
              <button className="btn btn-primary" onClick={() => onEdit(contractId)}>
                {t('detail.edit')}
              </button>
              <button className="btn btn-danger" onClick={handleDelete}>
                {t('detail.deleteContract')}
              </button>
              <button className="btn btn-ghost" onClick={onClose}>
                {t('dialog.close')}
              </button>
            </div>
          </>
        )}
      </DrawerShell>

      {confirmDelete && (
        <ConfirmDialog
          title={t('detail.deleteConfirmTitle')}
          body={t('detail.deleteConfirmBody', { name: detail?.contract.contract_name ?? '' })}
          confirmLabel={t('detail.deleteContract')}
          danger
          onConfirm={() => {
            setConfirmDelete(false)
            performDelete()
          }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}

      {alertState && (
        <InfoDialog title={alertState.title} onClose={() => setAlertState(null)}>
          <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{alertState.body}</p>
        </InfoDialog>
      )}
    </>
  )
}

function Field(props: { label: string; value: string; mono?: boolean; warn?: boolean }) {
  return (
    <div>
      <div style={{ color: 'var(--text-secondary)', marginBottom: 'var(--gap-xs)' }}>{props.label}</div>
      <div className={props.mono ? 'mono' : undefined} style={props.warn ? { color: 'var(--warning)' } : undefined}>
        {props.value}
      </div>
    </div>
  )
}

function invoiceText(raw: string | null): string {
  if (!raw) return '—'
  try {
    const parsed = JSON.parse(raw) as string[]
    return parsed.length ? parsed.join(translate('detail.listSeparator')) : '—'
  } catch {
    return raw
  }
}
