'use client'

import { KeyboardEvent, useRef } from 'react'
import { createColumnHelper, flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table'

import { fmtAmount } from '@/lib/api'
import { useT } from '@/lib/i18n'

export interface ItemRow {
  key: string
  item_name: string
  spec_model: string
  unit: string
  quantity: string
  unit_price: string
}

interface ItemsEditorProps {
  rows: ItemRow[]
  onChange: (rows: ItemRow[]) => void
  /** 【同步至合同金额】：回填主表单合同金额并触发保存/重算 */
  onSyncTotal: (total: number) => void
}

/** 可编辑列序号（货物名称→规格型号→单位→数量→单价） */
const FIELD_BY_COL = ['item_name', 'spec_model', 'unit', 'quantity', 'unit_price'] as const
const LAST_COL = FIELD_BY_COL.length - 1

/**
 * 清洗数字文本为数值（原 `lib/paste.ts` 的 cleanNumber，Excel 粘贴录入废止后内联保留供小计计算）。
 * - 去除千分位逗号（含全角逗号）、货币符号（¥￥$€）与空格（含全角空格）；
 * - 全角数字／全角小数点／全角负号转半角；
 * - 支持括号负数，如 `(1,234)` → `-1234`；
 * - 无法解析返回 `null`（如 `""`、`"-"`、`"abc"`、`"12元"`）。
 */
function cleanNumber(raw: string): number | null {
  let s: string = raw.trim()
  if (s === '') return null

  // 括号负数：(1,000) => -1000
  let negative = false
  const paren = /^\((.*)\)$/.exec(s)
  if (paren) {
    negative = true
    s = paren[1]
  }

  s = s
    // 货币符号、千分位逗号、各类空格
    .replace(/[¥￥$€,，\s\u3000]/g, '') // i18n-exempt 数字清洗正则
    // 全角数字 ０-９ => 0-9
    .replace(/[０-９]/g, (c: string): string => String.fromCharCode(c.charCodeAt(0) - 0xff10 + 0x30)) // i18n-exempt 数字清洗正则
    // 全角小数点 ． => .
    .replace(/．/g, '.') // i18n-exempt 数字清洗正则
    // 全角负号 － / 数学减号 − => -
    .replace(/[－−]/g, '-') // i18n-exempt 数字清洗正则

  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) return null

  const n: number = Number(s)
  return negative ? -Math.abs(n) : n
}

export function emptyRow(): ItemRow {
  return { key: Math.random().toString(36).slice(2), item_name: '', spec_model: '', unit: '', quantity: '', unit_price: '' }
}

export function rowSubtotal(row: ItemRow): number {
  const quantity = cleanNumber(row.quantity) ?? 0
  const unitPrice = cleanNumber(row.unit_price) ?? 0
  return Math.round(quantity * unitPrice * 100) / 100
}

export function rowsTotal(rows: ItemRow[]): number {
  return Math.round(rows.reduce((sum, row) => sum + rowSubtotal(row), 0) * 100) / 100
}

/** 有效行：名称非空（空行保存时丢弃） */
export function meaningfulRows(rows: ItemRow[]): ItemRow[] {
  return rows.filter((row) => row.item_name.trim() !== '')
}

export default function ItemsEditor({ rows, onChange, onSyncTotal }: ItemsEditorProps) {
  const t = useT()
  const containerRef = useRef<HTMLDivElement>(null)

  const updateCell = (index: number, field: keyof ItemRow, value: string) => {
    const next = rows.map((row, i) => (i === index ? { ...row, [field]: value } : row))
    onChange(next)
  }

  const focusCell = (rowIndex: number, col: number) => {
    requestAnimationFrame(() => {
      const el = containerRef.current?.querySelector<HTMLInputElement>(`[data-cell="${rowIndex}-${col}"]`)
      el?.focus()
      el?.select()
    })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>, rowIndex: number, col: number) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    if (col < LAST_COL) {
      focusCell(rowIndex, col + 1)
      return
    }
    // 行尾 Enter：自动追加新行并聚焦首列
    if (rowIndex === rows.length - 1) {
      onChange([...rows, emptyRow()])
    }
    focusCell(rowIndex + 1, 0)
  }

  const columns = [
    columnHelper.display({
      id: 'index',
      header: t('items.index'),
      cell: ({ row }) => <span className="mono">{row.index + 1}</span>,
    }),
    columnHelper.accessor('item_name', {
      header: t('items.itemName'),
      cell: ({ row }) => (
        <input
          className="cell-input"
          data-cell={`${row.index}-0`}
          value={row.original.item_name}
          onChange={(event) => updateCell(row.index, 'item_name', event.target.value)}
          onKeyDown={(event) => onKeyDown(event, row.index, 0)}
        />
      ),
    }),
    columnHelper.accessor('spec_model', {
      header: t('items.specModel'),
      cell: ({ row }) => (
        <input
          className="cell-input"
          data-cell={`${row.index}-1`}
          value={row.original.spec_model}
          onChange={(event) => updateCell(row.index, 'spec_model', event.target.value)}
          onKeyDown={(event) => onKeyDown(event, row.index, 1)}
        />
      ),
    }),
    columnHelper.accessor('unit', {
      header: t('items.unit'),
      cell: ({ row }) => (
        <input
          className="cell-input cell-input--center"
          data-cell={`${row.index}-2`}
          value={row.original.unit}
          onChange={(event) => updateCell(row.index, 'unit', event.target.value)}
          onKeyDown={(event) => onKeyDown(event, row.index, 2)}
        />
      ),
    }),
    columnHelper.accessor('quantity', {
      header: t('items.quantity'),
      cell: ({ row }) => (
        <input
          className="cell-input cell-input--mono"
          data-cell={`${row.index}-3`}
          value={row.original.quantity}
          inputMode="decimal"
          onChange={(event) => updateCell(row.index, 'quantity', event.target.value)}
          onKeyDown={(event) => onKeyDown(event, row.index, 3)}
        />
      ),
    }),
    columnHelper.accessor('unit_price', {
      header: t('items.unitPrice'),
      cell: ({ row }) => (
        <input
          className="cell-input cell-input--mono"
          data-cell={`${row.index}-4`}
          value={row.original.unit_price}
          inputMode="decimal"
          onChange={(event) => updateCell(row.index, 'unit_price', event.target.value)}
          onKeyDown={(event) => onKeyDown(event, row.index, 4)}
        />
      ),
    }),
    columnHelper.display({
      id: 'subtotal',
      header: t('items.subtotal'),
      cell: ({ row }) => (
        <span className="cell-input cell-input--mono cell-input--readonly mono">{fmtAmount(rowSubtotal(row.original))}</span>
      ),
    }),
    columnHelper.display({
      id: 'ops',
      header: '',
      cell: ({ row }) => (
        <button
          type="button"
          className="row-delete-btn"
          title={t('items.deleteRow')}
          onClick={() => onChange(rows.filter((_, i) => i !== row.index))}
        >
          ×
        </button>
      ),
    }),
  ]

  const table = useReactTable({ data: rows, columns, getCoreRowModel: getCoreRowModel() })
  const total = rowsTotal(rows)

  // 列对齐与自适应列宽（表头与单元格同对齐，杜绝错位）
  const COL_ALIGN: Record<string, string> = {
    index: 'col-c',
    item_name: 'col-l',
    spec_model: 'col-l',
    unit: 'col-c',
    quantity: 'col-r',
    unit_price: 'col-r',
    subtotal: 'col-r',
    ops: 'col-c',
  }
  const COL_WIDTH: Record<string, string> = {
    index: '6%',
    item_name: '25%',
    spec_model: '19%',
    unit: '8%',
    quantity: '10%',
    unit_price: '14%',
    subtotal: '15%',
    ops: '3%',
  }

  return (
    <div ref={containerRef}>
      <table className="items-table">
        <colgroup>
          {table.getAllLeafColumns().map((col) => (
            <col key={col.id} style={{ width: COL_WIDTH[col.id] }} />
          ))}
        </colgroup>
        <thead>
          {table.getHeaderGroups().map((headerGroup) => (
            <tr key={headerGroup.id}>
              {headerGroup.headers.map((header) => (
                <th key={header.id} className={COL_ALIGN[header.id] ?? ''}>
                  {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr key={row.original.key}>
              {row.getVisibleCells().map((cell) => (
                <td key={cell.id} className={COL_ALIGN[cell.column.id] ?? ''}>
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="items-footer">
        <button type="button" className="btn btn-ghost" onClick={() => onChange([...rows, emptyRow()])}>
          {t('items.addRow')}
        </button>
        <div className="items-total">
          {t('items.totalLabel')}
          <span className="mono">{fmtAmount(total)}</span>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => onSyncTotal(total)}>
          {t('items.syncTotal')}
        </button>
      </div>
    </div>
  )
}

const columnHelper = createColumnHelper<ItemRow>()
