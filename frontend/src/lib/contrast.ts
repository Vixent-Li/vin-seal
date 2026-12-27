/**
 * 对比度取色算法（WCAG 2.1 相对亮度）。
 * 用途：强调色/悬停色/危险色填充上的文字，按背景亮度自动裁定黑/白，
 * 任何配色下按钮文字都可读（取代固定 --accent-contrast 的半阶色翻车问题）。
 */

/** 把任意 CSS 颜色（hex/rgb/color-mix 等）解析为 [r,g,b]，借 DOM 计算值兜底。 */
export function parseColor(color: string): [number, number, number] | null {
  const probe = document.createElement('span')
  probe.style.color = color
  probe.style.position = 'absolute'
  probe.style.visibility = 'hidden'
  document.body.appendChild(probe)
  const computed = getComputedStyle(probe).color
  probe.remove()
  const m = computed.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/)
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])]
  // color-mix 等现代函数序列化为 color(srgb r g b)（分量 0~1），需换算 0~255
  const m2 = computed.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/)
  if (m2) {
    return [Math.round(Number(m2[1]) * 255), Math.round(Number(m2[2]) * 255), Math.round(Number(m2[3]) * 255)]
  }
  return null
}

/** WCAG 相对亮度（0=黑，1=白）。 */
export function relativeLuminance([r, g, b]: [number, number, number]): number {
  const channel = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

/** WCAG 对比度（1 ~ 21）。 */
export function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la]
  return (hi + 0.05) / (lo + 0.05)
}

const LIGHT_TEXT = '#FBF7EF'
const DARK_TEXT = '#1B1815'

/**
 * 为给定背景色裁定前景文字色：取黑/白中对比度更高者（≥ 4.5:1 达标优先）。
 * 返回 CSS 颜色字符串，可直接写入 CSS 变量。
 */
export function pickTextColor(bgColor: string): string {
  const bg = parseColor(bgColor)
  if (!bg) return LIGHT_TEXT
  const light = parseColor(LIGHT_TEXT)!
  const dark = parseColor(DARK_TEXT)!
  const ratioLight = contrastRatio(bg, light)
  const ratioDark = contrastRatio(bg, dark)
  return ratioLight >= ratioDark ? LIGHT_TEXT : DARK_TEXT
}

/**
 * 同色系可读「墨色」：把强调色向黑/白混合，取第一个对页面底色 ≥ 4.5:1 的色阶。
 * 用途：亮底黑字体系下，强调色作为「文字/功能描边」时仍需可读（fill 与 ink 分离）。
 * theme='light' 向深墨混合，theme='dark' 向亮白混合。
 */
export function pickReadableInk(hueColor: string, bgColor: string, theme: 'light' | 'dark'): string {
  const hue = parseColor(hueColor)
  const bg = parseColor(bgColor)
  if (!hue || !bg) return theme === 'light' ? DARK_TEXT : LIGHT_TEXT
  const anchor: [number, number, number] = theme === 'light' ? parseColor(DARK_TEXT)! : parseColor(LIGHT_TEXT)!
  for (let step = 0; step <= 12; step++) {
    const t = step / 12
    const mixed: [number, number, number] = [
      Math.round(hue[0] * (1 - t) + anchor[0] * t),
      Math.round(hue[1] * (1 - t) + anchor[1] * t),
      Math.round(hue[2] * (1 - t) + anchor[2] * t),
    ]
    if (contrastRatio(mixed, bg) >= 4.5) return `rgb(${mixed[0]}, ${mixed[1]}, ${mixed[2]})`
  }
  return theme === 'light' ? DARK_TEXT : LIGHT_TEXT
}
