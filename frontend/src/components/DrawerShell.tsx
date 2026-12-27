'use client'

import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'

import { useT } from '@/lib/i18n'

interface DrawerShellProps {
  onClose: () => void
  /** 悬浮返回按钮文案（默认「返回列表」） */
  backLabel?: string
  /** 标题栏（h2 文案或自定义节点），用于无标题内容时占位；一般不需要 */
  children: ReactNode
}

/** 根元素 zoom（字号档位缩放）：边栏宽度按渲染像素折算。 */
function rootZoom(): number {
  const z = Number(getComputedStyle(document.documentElement).zoom)
  return Number.isFinite(z) && z > 0 ? z : 1
}

/** 最小宽度 = 实际渲染分辨率宽度的一半（多屏取最大者），且不超过视口可用宽。 */
function minWidthPx(): number {
  const halfScreen = Math.floor(Math.max(window.screen.width, window.screen.availWidth) / 2)
  return Math.min(halfScreen, Math.max(480, window.innerWidth - 96))
}

function defaultWidthPx(): number {
  return Math.max(minWidthPx(), Math.min(Math.floor(window.innerWidth * 0.68), window.innerWidth - 64))
}

/** 右侧边栏外壳：不因点击空白消失；外部悬浮大按钮「返回列表」；左缘可拖拽调宽（最小半屏宽）。关闭时 200ms 滑出动画后再卸载。 */
export default function DrawerShell({ onClose, backLabel, children }: DrawerShellProps) {
  const t = useT()
  const backText = backLabel ?? t('drawer.backToList')
  const [width, setWidth] = useState(defaultWidthPx)
  const [closing, setClosing] = useState(false)
  const draggingRef = useRef(false)
  const closeTimerRef = useRef<number | null>(null)

  /** 统一关闭入口：先播 200ms 滑出动画，再通知父级卸载。 */
  const requestClose = useCallback(() => {
    if (closing) return
    setClosing(true)
    closeTimerRef.current = window.setTimeout(() => onClose(), 200)
  }, [closing, onClose])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
    }
  }, [])

  const onDragStart = useCallback((e: MouseEvent<HTMLDivElement>) => {
    e.preventDefault()
    draggingRef.current = true
    const startX = e.clientX
    const startWidth = width
    const min = minWidthPx()
    const max = Math.max(min, window.innerWidth - 48)
    const onMove = (ev: globalThis.MouseEvent) => {
      if (!draggingRef.current) return
      const next = startWidth + (startX - ev.clientX) // 左缘左移 = 加宽
      setWidth(Math.min(max, Math.max(min, next)))
    }
    const onUp = () => {
      draggingRef.current = false
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }, [width])

  // Esc 关闭（键盘可达性；点击空白不关闭）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [requestClose])

  return (
    <>
      {/* 遮罩仅作景深视觉，点击不退出边栏 */}
      <div className="modal-overlay" />
      <button
        type="button"
        className="drawer-back-btn"
        style={{ right: width / rootZoom() + 28, opacity: closing ? 0 : 1 }}
        onClick={requestClose}
      >
        <ChevronLeft size={22} /> {backText}
      </button>
      <aside className={closing ? 'drawer drawer--open drawer--closing' : 'drawer drawer--open'} style={{ width: width / rootZoom() }}>
        <div className="drawer-resizer" onMouseDown={onDragStart} title={t('drawer.resizeHint')} />
        {children}
      </aside>
    </>
  )
}
