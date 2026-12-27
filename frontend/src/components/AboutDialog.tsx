'use client'

/**
 * 关于窗口（docs/about-template.md 家族模板）。
 * 字段顺序、开发者信息、家族落款按模板执行；文案走 t()，品牌名/协议名除外。
 */
import Logo from '@/components/Logo'
import { useT } from '@/lib/i18n'

interface AboutDialogProps {
  onClose: () => void
}

export const APP_VERSION = 'Beta 0.1.1' // i18n-exempt 版本号（与 config.APP_VERSION 同步）
export const APP_SEMVER = '0.1.1' // i18n-exempt 语义化版本（与 config.APP_SEMVER / 发布 tag 同步）

function InfoRow(props: { label: string; value: string; mono?: boolean }) {
  return (
    <>
      <dt style={{ color: 'var(--text-secondary)' }}>{props.label}</dt>
      <dd style={{ margin: 0 }} className={props.mono ? 'mono' : undefined}>
        {props.value}
      </dd>
    </>
  )
}

/** 关于对话框：展示应用信息（品牌/版本/版权/开发者/联系/协议/致谢/数据安全/家族落款） */
export default function AboutDialog({ onClose }: AboutDialogProps) {
  const t = useT()
  return (
    <>
      <div className="modal-overlay" onClick={onClose} />
      <div
        className="modal-card modal-card--pop"
        style={{
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          zIndex: 120,
          width: 'min(460px, 92vw)',
          padding: 'var(--gap-xl)',
        }}
        role="dialog"
        aria-modal="true"
        aria-label={t('about.title')}
      >
        {/* 品牌行：LOGO（brand-guidelines.md）+ 一句话定位 */}
        <div className="about-brand" style={{ gap: 'var(--gap-md)' }}>
          <Logo size="lg" />
          <p style={{ margin: '8px 0 0', color: 'var(--text-secondary)' }}>{t('about.tagline')}</p>
        </div>
        <div className="divider" />
        <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 'var(--gap-sm) var(--gap-lg)', margin: 0 }}>
          <InfoRow label={t('about.version')} value={APP_VERSION} mono />
          <InfoRow label={t('about.copyright')} value="© 2026 VINLAB" mono />
          <InfoRow label={t('about.developer')} value="VINLAB" />
          <InfoRow label={t('about.github')} value="github.com/Vixent-Li" mono />
          <InfoRow label={t('about.email')} value="vinerjason@qq.com" mono />
          <InfoRow label={t('about.license')} value="MIT License" mono />
          <InfoRow label={t('about.thanks')} value="FastAPI · PyWebView · SQLCipher · Noto Sans SC · Roboto Mono" />
          <InfoRow label={t('about.dataSecurity')} value={t('about.dataSecurityValue')} />
        </dl>

        <div className="divider" />
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--gap-md)' }}>
          <span style={{ color: 'var(--text-secondary)', fontSize: 'var(--font-size-sm)' }}>{t('about.builtOn')}</span>
          <button className="btn btn-primary" onClick={onClose}>
            {t('dialog.close')}
          </button>
        </div>
      </div>
    </>
  )
}
