'use client'
import { useEffect, useState } from 'react'
import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from '@tanstack/react-table'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Plus, Search, X } from 'lucide-react'

import { type Contract } from '@/lib/api'
import { translate, useT } from '@/lib/i18n'
import { contractColumns } from '@/components/ContractList'

interface ContractWorkbenchProps {
  contracts: Contract[]
  total: number
  loading: boolean
  error: string | null
  onSearch: (query: string) => void
  onRowClick: (contract: Contract) => void
}

type SortField = 'sign_date' | 'our_owner' | 'party_owner' | 'total_amount' | 'paid_amount' | 'unpaid_amount'

const FIELD_OPTIONS: { value: SortField; labelKey: string }[] = [
  { value: 'sign_date', labelKey: 'field.signDate' },
  { value: 'total_amount', labelKey: 'field.totalAmount' },
  { value: 'paid_amount', labelKey: 'field.paidAmount' },
  { value: 'unpaid_amount', labelKey: 'field.unpaidAmount' },
  { value: 'party_owner', labelKey: 'field.partyOwner' },
  { value: 'our_owner', labelKey: 'field.ourOwner' },
]

const NAME_FIELDS: SortField[] = ['our_owner', 'party_owner']

function fieldLabel(id: string): string {
  const option = FIELD_OPTIONS.find((o) => o.value === id)
  return option ? translate(option.labelKey) : id
}

function dirHint(id: string, desc: boolean): string {
  if (NAME_FIELDS.includes(id as SortField)) return desc ? 'Z → A' : 'A → Z'
  if (id === 'sign_date') return desc ? translate('bench.dirDateDesc') : translate('bench.dirDateAsc')
  return desc ? translate('bench.dirAmtDesc') : translate('bench.dirAmtAsc')
}

interface SortChipProps {
  id: string
  desc: boolean
  level: 'primary' | 'secondary'
  options: { value: SortField; labelKey: string }[]
  onPick: (field: SortField) => void
  onToggleDir: () => void
  onRemove: () => void
}

/** 排序 chip：点击字段名换依据、点箭头翻方向、点 ✕ 移除；「＋ 添加」挂二次排序。 */
function SortChip({ id, desc, level, options, onPick, onToggleDir, onRemove }: SortChipProps) {
  const t = useT()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest('.sort-chip__panel') && !target.closest('.sort-chip__field')) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  return (
    <span className={`sort-chip${level === 'secondary' ? ' sort-chip--secondary' : ''}`}>
      {level === 'secondary' && <span className="sort-chip__level">{t('bench.levelSecondary')}</span>}
      <button type="button" className="sort-chip__field" onClick={() => setOpen((v) => !v)} title={t('bench.changeSortField')}>
        {fieldLabel(id)}
      </button>
      <button type="button" className="sort-chip__dir" onClick={onToggleDir} title={t('bench.dirTip', { dir: dirHint(id, desc) })}>
        {desc ? <ArrowDown size={14} /> : <ArrowUp size={14} />} {dirHint(id, desc)}
      </button>
      <button type="button" className="sort-chip__remove" onClick={onRemove} title={t('bench.removeSort')}>
        <X size={14} />
      </button>
      {open && (
        <span className="drop__panel sort-chip__panel">
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              className={`drop__item${o.value === id ? ' drop__item--active' : ''}`}
              onClick={() => {
                onPick(o.value)
                setOpen(false)
              }}
            >
              {t(o.labelKey)}
            </button>
          ))}
        </span>
      )}
    </span>
  )
}

/** 合同管理台：回车搜索 + TanStack 双键排序（chip 交互）+ 分页。 */
export default function ContractWorkbench({ contracts, total, loading, error, onSearch, onRowClick }: ContractWorkbenchProps) {
  const t = useT()
  const [keyword, setKeyword] = useState('')
  const [sorting, setSorting] = useState<SortingState>([{ id: 'sign_date', desc: true }])
  const [addOpen, setAddOpen] = useState(false)

  const table = useReactTable({
    data: contracts,
    columns: contractColumns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    enableSortingRemoval: false,
    enableMultiSort: true,
    isMultiSortEvent: (e) => (e as MouseEvent).shiftKey,
    initialState: { pagination: { pageSize: 10 } },
  })

  // 数据变化（新搜索）回到第一页
  useEffect(() => {
    table.setPageIndex(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contracts])

  const rows = table.getRowModel().rows
  const pageIndex = table.getState().pagination.pageIndex
  const pageCount = Math.max(1, table.getPageCount())

  const usedFields = sorting.map((s) => s.id as SortField)
  const available = FIELD_OPTIONS.filter((o) => !usedFields.includes(o.value))

  const setLevel = (level: number, patch: Partial<SortingState[number]>) => {
    setSorting((prev) => prev.map((s, i) => (i === level ? { ...s, ...patch } : s)))
  }

  const triggerSearch = () => onSearch(keyword.trim())

  return (
    <div className="workbench">
      <div className="workbench__toolbar">
        <div className="search-box">
          <span className="search-box__icon" title={t('bench.searchEnterTip')}>
            <Search size={18} />
          </span>
          <input
            className="search-box__input"
            type="search"
            placeholder={t('bench.searchPlaceholder')}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') triggerSearch()
            }}
          />
          <button type="button" className="btn btn-primary" style={{ minHeight: 34, padding: '0 var(--gap-md)' }} onClick={triggerSearch}>
            {t('bench.search')}
          </button>
        </div>

        <div className="sort-rule">
          <span className="sort-group__label">{t('bench.sortRules')}</span>
          {sorting.map((s, idx) => (
            <SortChip
              key={s.id}
              id={s.id}
              desc={s.desc ?? false}
              level={idx === 0 ? 'primary' : 'secondary'}
              options={FIELD_OPTIONS.filter((o) => o.value === s.id || !usedFields.includes(o.value))}
              onPick={(field) => setLevel(idx, { id: field })}
              onToggleDir={() => setLevel(idx, { desc: !(s.desc ?? false) })}
              onRemove={() => setSorting((prev) => prev.filter((_, i) => i !== idx))}
            />
          ))}
          {sorting.length < 2 && (
            <span className="drop" style={{ position: 'relative' }}>
              <button type="button" className="sort-chip sort-chip--add" onClick={() => setAddOpen((v) => !v)}>
                <Plus size={14} /> {t('bench.addSecondarySort')}
              </button>
              {addOpen && (
                <span className="drop__panel sort-chip__panel">
                  {available.length === 0 ? (
                    <span className="drop__empty">{t('bench.noSortFields')}</span>
                  ) : (
                    available.map((o) => (
                      <button
                        key={o.value}
                        type="button"
                        className="drop__item"
                        onClick={() => {
                          setSorting((prev) => [...prev, { id: o.value, desc: !NAME_FIELDS.includes(o.value) }])
                          setAddOpen(false)
                        }}
                      >
                        {t(o.labelKey)}
                      </button>
                    ))
                  )}
                </span>
              )}
            </span>
          )}
          {sorting.length > 1 && (
            <span className="sort-group__label" style={{ opacity: 0.75 }}>{t('bench.shiftHint')}</span>
          )}
        </div>
      </div>

      {error && <div className="empty-hint">{t('bench.loadFailed', { error })}</div>}
      {!error && loading && <div className="empty-hint">{t('bench.loading')}</div>}
      {!error && !loading && contracts.length === 0 && (
        <div className="empty-hint">{t('bench.empty')}</div>
      )}

      {!error && !loading && contracts.length > 0 && (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="table">
            <thead>
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map((header) => {
                    const sorted = header.column.getIsSorted()
                    return (
                      <th
                        key={header.id}
                        className={header.column.getCanSort() ? 'th-sortable' : undefined}
                        onClick={header.column.getCanSort() ? header.column.getToggleSortingHandler() : undefined}
                        title={header.column.getCanSort() ? t('bench.sortTip') : undefined}
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        {sorted === 'asc' && <ArrowUp className="th-sort-icon th-sort-icon--on" size={14} />}
                        {sorted === 'desc' && <ArrowDown className="th-sort-icon th-sort-icon--on" size={14} />}
                        {header.column.getCanSort() && !sorted && <ArrowDown className="th-sort-icon" size={14} />}
                      </th>
                    )
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  className={row.original.unpaid_amount > 0 ? 'row--debt' : undefined}
                  onClick={() => onRowClick(row.original)}
                  style={{ cursor: 'pointer' }}
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="divider" />
          <div style={{ padding: 'var(--gap-md)' }}>
            {t('bench.footerPre')} <span className="mono">{total}</span> {t('bench.footerPost')}
          </div>
        </div>
      )}

      <div className="pager">
        <span className="sort-group__label">{t('bench.perPage')}</span>
        <select
          className="select-mini"
          value={table.getState().pagination.pageSize}
          onChange={(e) => table.setPageSize(Number(e.target.value))}
        >
          <option value={10}>{t('bench.pageSizeOption', { n: 10 })}</option>
          <option value={30}>{t('bench.pageSizeOption', { n: 30 })}</option>
          <option value={50}>{t('bench.pageSizeOption', { n: 50 })}</option>
        </select>
        <span className="pager__spacer" />
        <button type="button" className="btn btn-ghost" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>
          <ChevronLeft size={16} /> {t('bench.prevPage')}
        </button>
        <span className="pager__info">
          {t('bench.pageInfo', { page: pageIndex + 1, pages: pageCount, rows: table.getSortedRowModel().rows.length })}
        </span>
        <button type="button" className="btn btn-ghost" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>
          {t('bench.nextPage')} <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}
