'use client'

import { useEffect, useRef, useState } from 'react'
import { CheckSquare, ChevronDown, Square } from 'lucide-react'

import { useT } from '@/lib/i18n'

interface HistoryInputProps {
  value: string
  onChange: (value: string) => void
  options: string[]
  /** 是否已打钩为「新建合同默认预填」 */
  pinned: boolean
  onPin: (pinned: boolean) => void
  placeholder?: string
  mono?: boolean
}

/** 历史值下拉输入（自绘风格）+ 「默认预填」打钩。 */
export default function HistoryInput({ value, onChange, options, pinned, onPin, placeholder, mono }: HistoryInputProps) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const keyword = value.trim()
  const filtered = keyword ? options.filter((o) => o.includes(keyword)) : options

  return (
    <div className="drop" ref={rootRef}>
      <div className="history-field__row">
        <input
          className={`input${mono ? ' mono' : ''}`}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false)
          }}
        />
        <button type="button" className="pin-btn" title={t('history.expand')} onClick={() => setOpen((v) => !v)}>
          <ChevronDown size={18} />
        </button>
        <button
          type="button"
          className={`pin-btn${pinned ? ' pin-btn--on' : ''}`}
          title={pinned ? t('history.unpinTitle') : t('history.pinTitle')}
          onClick={() => onPin(!pinned)}
        >
          {pinned ? <CheckSquare size={18} /> : <Square size={18} />}
        </button>
      </div>
      {pinned && (
        <span className="form-field__hint">{t('history.pinnedHint', { value: value || t('history.empty') })}</span>
      )}

      {open && (
        <div className="drop__panel">
          {filtered.length === 0 ? (
            <div className="drop__empty">{t('history.emptyList')}</div>
          ) : (
            filtered.map((option) => (
              <button
                key={option}
                type="button"
                className="drop__item"
                onClick={() => {
                  onChange(option)
                  setOpen(false)
                }}
              >
                {option}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}
