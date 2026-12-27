import type { Metadata } from 'next'
import type { ReactNode } from 'react'

import { I18nProvider } from '@/lib/i18n'
import '@/styles/base.css'
import '@/styles/theme.css'
import '@/styles/theme-interactions.css'
import '@/styles/widgets.css'
import '@/styles/skeleton.css'

export const metadata: Metadata = {
  title: 'VIN-Seal 微章', // i18n-exempt 品牌名
  description: '轻量级单机合同与单据全生命周期管理器', // i18n-exempt 文档元数据
}

/**
 * 根布局：核心字体切片（Google 原生切片 woff2 全离线，315 片，见
 * docs/universal-standards.md §1）+ 双语 Provider + 家族风格包声明
 * （data-style = seal-parchment，universal-standards.md §7/§8）。
 */
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" data-style="seal-parchment" data-theme="light" suppressHydrationWarning>
      <body>
        <link rel="stylesheet" href="/fonts/fonts.css" precedence="vinlab-fonts" />
        <I18nProvider>{children}</I18nProvider>
      </body>
    </html>
  )
}
