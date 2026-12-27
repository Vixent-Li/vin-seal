'use client'

import { KeyboardEvent, useState } from 'react'

import { useT } from '@/lib/i18n'

interface TagInputProps {
  values: string[]
  onChange: (values: string[]) => void
  placeholder?: string
}

/** 发票号多标签输入：留空完全允许（SPEC 4.1：严禁因空发票号报错拦截）。 */
export default function TagInput({ values, onChange, placeholder }: TagInputProps) {
  const t = useT()
  const [draft, setDraft] = useState('')

  const commit = () => {
    const parts = draft
      .split(/[,，、;；\s]+/) // i18n-exempt 分隔符正则
      .map((part) => part.trim())
      .filter(Boolean)
    if (parts.length) {
      const merged = [...values]
      for (const part of parts) {
        if (!merged.includes(part)) merged.push(part)
      }
      onChange(merged)
    }
    setDraft('')
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault()
      commit()
    } else if (event.key === 'Backspace' && !draft && values.length) {
      onChange(values.slice(0, -1))
    }
  }

  return (
    <div className="tag-input" onClick={(event) => (event.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus()}>
      {values.map((value) => (
        <span key={value} className="tag-input__tag mono">
          {value}
          <button
            type="button"
            className="tag-input__remove"
            aria-label={t('tag.remove', { value })}
            onClick={() => onChange(values.filter((item) => item !== value))}
          >
            ×
          </button>
        </span>
      ))}
      <input
        className="tag-input__field mono"
        value={draft}
        placeholder={values.length ? '' : (placeholder ?? t('tag.placeholder'))}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
      />
    </div>
  )
}
