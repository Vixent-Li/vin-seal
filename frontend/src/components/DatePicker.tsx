'use client'

import { useEffect, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'

import { useT } from '@/lib/i18n'

/** 输入框占位示例（纯数字格式字面量） */
const DATE_PLACEHOLDER = '2026-05-01 / 20260501' // i18n-exempt 日期格式示例

/** 宽松日期解析：支持 20260501 / 2026-05-01 / 2026/5/1 / 2026.05.01 / 2026年5月1日 → YYYY-MM-DD。 */
export function parseDateInput(raw: string): string | null {
  const s = (raw || '').trim()
  if (!s) return null
  const cleaned = s.replace(/日/g, '').replace(/[年月./]/g, '-').replace(/-+$/, '') // i18n-exempt 日期解析正则
  let m = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (!m) m = s.replace(/\D/g, '').match(/^(\d{4})(\d{2})(\d{2})$/)
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null
  const date = new Date(y, mo - 1, d)
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

interface DatePickerProps {
  value: string
  onChange: (value: string) => void
}

/** 星期表头键序（周日 → 周六） */
const WEEKDAY_KEYS = ['date.sun', 'date.mon', 'date.tue', 'date.wed', 'date.thu', 'date.fri', 'date.sat']

function todayStr(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/** 自绘日期选择器（古典纸色风格）：文本宽松输入 + 日历弹层。 */
export default function DatePicker({ value, onChange }: DatePickerProps) {
  const t = useT()
  const [text, setText] = useState(value)
  const [error, setError] = useState(false)
  const [open, setOpen] = useState(false)
  const base = parseDateInput(value) || todayStr()
  const [view, setView] = useState(() => {
    const parsed = parseDateInput(value) || todayStr()
    return { year: Number(parsed.slice(0, 4)), month: Number(parsed.slice(5, 7)) }
  })
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => setText(value), [value])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const commit = (raw: string) => {
    const parsed = parseDateInput(raw)
    if (parsed) {
      setError(false)
      onChange(parsed)
      setView({ year: Number(parsed.slice(0, 4)), month: Number(parsed.slice(5, 7)) })
    } else {
      setError(raw.trim() !== '')
    }
  }

  const daysInMonth = new Date(view.year, view.month, 0).getDate()
  const firstWeekday = new Date(view.year, view.month - 1, 1).getDay()
  const cells: (string | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) =>
      `${view.year}-${String(view.month).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`,
    ),
  ]
  while (cells.length % 7 !== 0) cells.push(null)

  const step = (delta: number) => {
    const d = new Date(view.year, view.month - 1 + delta, 1)
    setView({ year: d.getFullYear(), month: d.getMonth() + 1 })
  }

  return (
    <div className="dp" ref={rootRef}>
      <div className="history-field__row">
        <input
          className="input mono"
          style={error ? { borderColor: 'var(--danger)' } : undefined}
          value={text}
          placeholder={DATE_PLACEHOLDER}
          onChange={(e) => setText(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              commit((e.target as HTMLInputElement).value)
            }
            if (e.key === 'Escape') setOpen(false)
          }}
        />
        <button
          type="button"
          className="pin-btn"
          title={t('date.openCalendar')}
          onClick={() => {
            const parsed = parseDateInput(text) || todayStr()
            setView({ year: Number(parsed.slice(0, 4)), month: Number(parsed.slice(5, 7)) })
            setOpen((v) => !v)
          }}
        >
          <CalendarDays size={18} />
        </button>
      </div>
      {error && <span className="form-field__hint--warn">{t('date.parseError')}</span>}

      {open && (
        <div className="dp__panel">
          <div className="dp__head">
            <button type="button" className="dp__nav" onClick={() => step(-1)} aria-label={t('date.prevMonth')}>
              <ChevronLeft size={18} />
            </button>
            <span className="dp__title">
              {t('date.monthTitle', { year: view.year, month: String(view.month).padStart(2, '0') })}
            </span>
            <button type="button" className="dp__nav" onClick={() => step(1)} aria-label={t('date.nextMonth')}>
              <ChevronRight size={18} />
            </button>
          </div>
          <div className="dp__week">
            {WEEKDAY_KEYS.map((w) => (
              <span key={w}>{t(w)}</span>
            ))}
          </div>
          <div className="dp__grid">
            {cells.map((day, idx) => {
              if (!day) return <span key={`pad-${idx}`} />
              const selected = day === base
              const isToday = day === todayStr()
              return (
                <button
                  key={day}
                  type="button"
                  className={`dp__day${selected ? ' dp__day--selected' : ''}${isToday ? ' dp__day--today' : ''}`}
                  onClick={() => {
                    onChange(day)
                    setText(day)
                    setError(false)
                    setOpen(false)
                  }}
                >
                  {Number(day.slice(8, 10))}
                </button>
              )
            })}
          </div>
          <div className="dp__foot">
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: '4px var(--gap-md)' }}
              onClick={() => {
                onChange(todayStr())
                setText(todayStr())
                setError(false)
                setOpen(false)
              }}
            >
              {t('date.today')}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: '4px var(--gap-md)' }}
              onClick={() => setOpen(false)}
            >
              {t('date.collapse')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
