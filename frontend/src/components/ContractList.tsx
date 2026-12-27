'use client'
import { createColumnHelper } from '@tanstack/react-table'

import { fmtAmount, type Contract } from '@/lib/api'
import { translate, useT } from '@/lib/i18n'

/** 中文拼音序（Intl.Collator zh） */
export const collator = new Intl.Collator('zh-Hans-CN')

interface StatusTagsProps {
  contract: Contract
}

/** 状态标签组：已结清/未结清 + 已开票/未开票（按合同满足项展示）。 */
export function StatusTags({ contract }: StatusTagsProps) {
  const t = useT()
  const settled = contract.unpaid_amount <= 0
  return (
    <span className="tag-list">
      <span className={`tag ${settled ? 'tag--ok' : 'tag--warn'}`}>{settled ? t('list.settled') : t('list.unsettled')}</span>
      <span className={`tag ${contract.is_invoiced ? 'tag--accent' : 'tag--muted'}`}>
        {contract.is_invoiced ? t('list.invoiced') : t('list.notInvoiced')}
      </span>
    </span>
  )
}

const columnHelper = createColumnHelper<Contract>()

/** 合同列定义（TanStack Table）：金额/日期/负责人支持排序，负责人走中文拼音序。 */
export const contractColumns = [
  columnHelper.accessor('our_contract_no', {
    header: () => translate('field.ourContractNo'),
    enableSorting: false,
    cell: (info) => <span className="mono">{info.getValue()}</span>,
  }),
  columnHelper.accessor('contract_name', {
    header: () => translate('field.contractName'),
    enableSorting: false,
    cell: (info) => <strong>{info.getValue()}</strong>,
  }),
  columnHelper.accessor('counterparty_name', {
    header: () => translate('field.counterparty'),
    enableSorting: false,
  }),
  columnHelper.accessor('party_owner', {
    header: () => translate('field.partyOwner'),
    sortDescFirst: false,
    sortingFn: (rowA, rowB, id) => collator.compare(String(rowA.getValue(id) ?? ''), String(rowB.getValue(id) ?? '')),
    cell: (info) => info.getValue() || <span style={{ color: 'var(--text-secondary)' }}>—</span>,
  }),
  columnHelper.accessor('sign_date', {
    header: () => translate('field.signDate'),
    sortDescFirst: true,
    cell: (info) => <span className="mono">{info.getValue()}</span>,
  }),
  columnHelper.accessor('total_amount', {
    header: () => translate('field.totalAmount'),
    sortDescFirst: true,
    cell: (info) => <span className="mono">{fmtAmount(info.getValue())}</span>,
  }),
  columnHelper.accessor('paid_amount', {
    header: () => translate('field.paidAmount'),
    sortDescFirst: true,
    cell: (info) => <span className="mono">{fmtAmount(info.getValue())}</span>,
  }),
  columnHelper.accessor('unpaid_amount', {
    header: () => translate('field.unpaidAmount'),
    sortDescFirst: true,
    cell: (info) => {
      const value = info.getValue()
      return (
        <span className="mono" style={value > 0 ? { color: 'var(--warning)' } : value < 0 ? { color: 'var(--danger)' } : undefined}>
          {fmtAmount(value)}
        </span>
      )
    },
  }),
  columnHelper.display({
    id: 'status',
    header: () => translate('field.status'),
    enableSorting: false,
    cell: (info) => <StatusTags contract={info.row.original} />,
  }),
]
