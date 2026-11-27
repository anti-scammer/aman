import { Download, Fingerprint, ShieldAlert, Smartphone } from 'lucide-react'
import { getAndroidApp } from '../api/client'
import { ErrorMessage } from '../components/Feedback'
import { useFetch } from '../hooks/useFetch'
import { useI18n } from '../i18n/LanguageContext'

/** "55.8", from bytes. */
function megabytes(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1)
}

export function DownloadApp() {
  const { t, lang } = useI18n()
  const { data: app, loading, error, reload } = useFetch(getAndroidApp)

  const published = app
    ? new Date(app.publishedAt).toLocaleDateString(lang === 'ar' ? 'ar' : 'en-GB', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : ''

  return (
    <div className="container">
      <header className="page-header">
        <div className="page-header-text">
          <span className="page-eyebrow">
            <Smartphone size={14} aria-hidden="true" /> {t('navApp')}
          </span>
          <h1>{t('appTitle')}</h1>
          <p>{t('appDesc')}</p>
        </div>
      </header>

      {loading && <p className="feedback">{t('loading')}</p>}
      {error != null && <ErrorMessage error={error} onRetry={reload} />}

      {!loading && error == null && app === null && (
        <div className="card app-download-card">
          <p className="app-not-published">{t('appNotPublished')}</p>
        </div>
      )}

      {app && (
        <div className="card app-download-card">
          <dl className="app-meta">
            <div>
              <dt>{t('appVersion')}</dt>
              <dd dir="ltr">{app.version}</dd>
            </div>
            <div>
              <dt>{t('appSize')}</dt>
              <dd>
                <span dir="ltr">{megabytes(app.size)}</span> {t('appMegabytes')}
              </dd>
            </div>
            <div>
              <dt>{t('appPublished')}</dt>
              <dd>{published}</dd>
            </div>
          </dl>

          <a className="btn btn-primary btn-lg app-download-button" href={app.url} download>
            <Download size={18} aria-hidden="true" />
            {t('appDownload')}
          </a>

          <details className="app-checksum">
            <summary>
              <Fingerprint size={15} aria-hidden="true" /> {t('appChecksumTitle')}
            </summary>
            <p>{t('appChecksumHint')}</p>
            <code dir="ltr">{app.sha256}</code>
          </details>
        </div>
      )}

      <section className="card app-install">
        <h2>{t('appInstallTitle')}</h2>
        <ol>
          <li>{t('appStep1')}</li>
          <li>{t('appStep2')}</li>
          <li>{t('appStep3')}</li>
          <li>{t('appStep4')}</li>
        </ol>
        <p className="app-warning">
          <ShieldAlert size={16} aria-hidden="true" />
          {t('appPlayProtect')}
        </p>
      </section>

      <section className="card app-ios">
        <h2>{t('appIosTitle')}</h2>
        <p>{t('appIosText')}</p>
      </section>
    </div>
  )
}
