'use client'

/**
 * 中/英切换（L1 强制双语，docs/universal-standards.md §3）。
 * 微章版：原生 CSS chip 样式（Tailwind 版在本项目无样式表支撑）。
 */
import { LANGS, LANG_LABELS, useI18n, type Lang } from '@/lib/i18n'

export function LangSwitch() {
  const { lang, setLang } = useI18n()
  return (
    <div className="lang-switch" role="group" aria-label="Language">
      {LANGS.map((item: Lang) => {
        const active = item === lang
        return (
          <button
            key={item}
            type="button"
            onClick={() => setLang(item)}
            aria-pressed={active}
            className={active ? 'nav-pill nav-pill--active' : 'nav-pill'}
            style={{ padding: '4px 12px', fontSize: 'var(--font-size-sm)' }}
          >
            {LANG_LABELS[item]}
          </button>
        )
      })}
    </div>
  )
}
