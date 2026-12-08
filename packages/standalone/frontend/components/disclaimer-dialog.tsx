import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DISCLAIMER, DISCLAIMER_VERSION } from '../disclaimer'
import { management } from '../management'
import { useTranslation } from 'react-i18next'
import '../disclaimer.css'

/**
 * The disclaimer, shown once on the first console visit and reopenable from the
 * sidebar afterwards.
 *
 * It is not a gate: acknowledging writes a settings key, and the model lanes
 * work whether or not it has been read. The copy itself lives in
 * `src/disclaimer.js` so the plugin's settings page says exactly the same thing.
 */
export function DisclaimerDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (open && !node.open) node.showModal()
    if (!open && node.open) node.close()
  }, [open])
  if (!open) return null
  const dismiss = async () => {
    if (busy) return
    setBusy(true); setError('')
    try {
      await management('/disclaimer/ack', {})
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('disclaimer.saveFailed'))
    } finally { setBusy(false) }
  }
  return createPortal(
    <dialog ref={dialog} className="ofm-disclaimer-dialog" aria-labelledby="ofm-disclaimer-title"
      onCancel={event => { event.preventDefault(); if (!busy) void dismiss() }}>
      <header>
        <span className="ofm-disclaimer-eyebrow">OUR FREE MODEL</span>
        <h2 id="ofm-disclaimer-title">{t('disclaimer.title')}</h2>
        <p>{t('disclaimer.subtitle')}</p>
      </header>
      <div className="ofm-disclaimer-body">
        <p className="ofm-disclaimer-intro">{t('disclaimer.intro')}</p>
        {t('disclaimer.sections').map((section: { id: string; heading: string; body: string }) => (
          <section key={section.id}>
            <h3>{t(section.heading)}</h3>
            <p>{t(section.body)}</p>
          </section>
        ))}
      </div>
      <footer>
        <span className="ofm-disclaimer-version">{t('disclaimer.version', { version: DISCLAIMER_VERSION })}</span>
        {error && <span className="ofm-disclaimer-error" role="alert">{error}</span>}
        <button type="button" className="primary" disabled={busy} onClick={() => void dismiss()}>
          {busy ? t('disclaimer.saving') : t('disclaimer.accept')}
        </button>
      </footer>
    </dialog>,
    document.body,
  )
}