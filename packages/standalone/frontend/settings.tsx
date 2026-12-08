import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { CircleAlert, Check, LoaderCircle, RotateCcw, Save, Settings2, RefreshCw, ShieldCheck } from 'lucide-react'
import { Badge, Button, Card, Input } from './components/ui'
import { settingsDraft, settingsChanged, syncSettings, validateSettingsDraft } from './settings-data.mjs'
import { visibilityCopy } from './visibility-data.mjs'
import { useTranslation } from 'react-i18next'
import type { Host, Summary } from './types'
import './settings.css'

type Draft = ReturnType<typeof settingsDraft>
type NumberField = 'defaultMaxTokens' | 'probeIntervalMinutes' | 'laneMaxTries'

const connectionError = (reason: unknown, t: (key: string) => string) => reason instanceof Error
  ? reason.name === 'TimeoutError' ? t('settings.saveTimeout')
    : reason instanceof TypeError && /fetch/i.test(reason.message) ? t('settings.connectFailed')
    : reason.message : t('settings.saveFailed')

export function Settings({ summary, host, active }: { summary: Summary; host: Host; active: boolean }) {
  const { t } = useTranslation()
  const visibility = visibilityCopy(document.documentElement.lang)
  const [state, setState] = useState(() => ({ saved: summary.settings, draft: settingsDraft(summary.settings) }))
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Partial<Record<NumberField, string>>>({})
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [exitNote, setExitNote] = useState('')
  const [clearingExits, setClearingExits] = useState(false)
  const savingRef = useRef(false)
  const mounted = useRef(true)
  const activeRef = useRef(active)
  const generation = useRef(0)
  activeRef.current = active
  useEffect(() => () => { mounted.current = false; generation.current++ }, [])
  useEffect(() => {
    if (!active) { generation.current++; setMessage(''); setError('') }
  }, [active])
  useEffect(() => {
    setState(previous => syncSettings(previous, summary.settings, savingRef.current))
  }, [summary.settings])
  const dirty = settingsChanged(state.draft, state.saved)
  const laneExitLabels: string[] = summary.settings.freeLane?.proxies ?? []
  const clearExits = async () => {
    if (clearingExits || !activeRef.current) return
    setClearingExits(true)
    setExitNote('')
    try {
      const cleared = await host.clearLaneExits()
      if (!mounted.current) return
      setExitNote(t('settings.exitsCleared', { count: cleared }))
      try { await host.refresh() } catch { /* ignored */ }
    } catch (reason) {
      if (mounted.current) setExitNote(connectionError(reason, t))
    } finally {
      if (mounted.current) setClearingExits(false)
    }
  }
  const update = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setState(previous => ({ ...previous, draft: { ...previous.draft, [key]: value } }))
    setErrors(previous => ({ ...previous, [key]: undefined }))
    setMessage(''); setError('')
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (savingRef.current || !activeRef.current) return
    const validation = validateSettingsDraft(state.draft)
    setErrors(validation.errors); setMessage(''); setError('')
    if (!validation.patch) return
    const started = ++generation.current
    const feedbackCurrent = () => mounted.current && activeRef.current && started === generation.current
    savingRef.current = true
    setSaving(true)
    try {
      const saved = await host.saveSettings(validation.patch)
      if (!mounted.current) return
      setState({ saved, draft: settingsDraft(saved) })
      if (feedbackCurrent()) setMessage(t('settings.saved'))
      try { await host.refresh() } catch {
        if (feedbackCurrent()) setMessage(t('settings.savedRefreshFailed'))
      }
    } catch (reason) {
      if (!mounted.current) return
      setSaving(false)
      setError(connectionError(reason, t))
    } finally {
      if (mounted.current) savingRef.current = false
    }
  }
  const activeRef = { current: active }
  const mounted = { current: true }

  return (
    <form className="settings-page" onSubmit={submit}>
      <header className="page-header">
        <h1>{t('settings.title')}</h1>
        <div className="page-header-actions">
          <Button type="submit" variant="primary" disabled={saving || !dirty}>
            <Save size={16} className={saving ? 'spinning' : ''} />
            {saving ? t('settings.saving') : dirty ? t('settings.save') : t('settings.upToDate')}
          </Button>
        </div>
      </header>
      {message && <div className="notice notice-enter" role="status">{message}<button className="text-button" onClick={() => setMessage('')}>{t('common.close')}</button></div>}
      {error && <div className="notice error-notice notice-enter" role="alert"><CircleAlert size={16} /><span>{error}</span><button className="text-button" onClick={() => setError('')}>{t('common.close')}</button></div>}
      <div className="settings-grid">
        <Card className="settings-card">
          <h2><Settings2 size={18} /> {t('settings.general')}</h2>
          <div className="setting-row">
            <label>{t('settings.enabled')}</label>
            <label className="toggle">
              <input type="checkbox" checked={state.draft.enabled} onChange={e => update('enabled', e.target.checked)} />
              <span className="toggle-slider" />
            </label>
          </div>
          <div className="setting-row">
            <label>{t('settings.port')}</label>
            <Input type="number" min={0} max={65535} value={state.draft.port} onChange={e => update('port', Number(e.target.value) || 0)} />
            {errors.port && <span className="setting-error">{errors.port}</span>}
          </div>
          <div className="setting-row">
            <label>{t('settings.defaultMaxTokens')}</label>
            <Input type="number" min={1} value={state.draft.defaultMaxTokens} onChange={e => update('defaultMaxTokens', Number(e.target.value) || 0)} />
            {errors.defaultMaxTokens && <span className="setting-error">{errors.defaultMaxTokens}</span>}
          </div>
          <div className="setting-row">
            <label>{t('settings.probeInterval')}</label>
            <Input type="number" min={0} value={state.draft.probeIntervalMinutes} onChange={e => update('probeIntervalMinutes', Number(e.target.value) || 0)} />
            {errors.probeIntervalMinutes && <span className="setting-error">{errors.probeIntervalMinutes}</span>}
          </div>
          <div className="setting-row">
            <label>{t('settings.laneMaxTries')}</label>
            <Input type="number" min={1} value={state.draft.laneMaxTries} onChange={e => update('laneMaxTries', Number(e.target.value) || 0)} />
            {errors.laneMaxTries && <span className="setting-error">{errors.laneMaxTries}</span>}
          </div>
          <div className="setting-row">
            <label>{t('settings.autoUpdateExtensions')}</label>
            <label className="toggle">
              <input type="checkbox" checked={state.draft.autoUpdateExtensions} onChange={e => update('autoUpdateExtensions', e.target.checked)} />
              <span className="toggle-slider" />
            </label>
          </div>
          <div className="setting-row">
            <label>{t('settings.developerPlugins')}</label>
            <label className="toggle">
              <input type="checkbox" checked={state.draft.developerPlugins} onChange={e => update('developerPlugins', e.target.checked)} />
              <span className="toggle-slider" />
            </label>
          </div>
        </Card>
        <Card className="settings-card">
          <h2><RotateCcw size={18} /> {t('settings.api')}</h2>
          <div className="setting-row">
            <label>{t('settings.managementKey')}</label>
            <div className="key-display">
              <Input type="password" value={state.saved.managementKey} readOnly />
              <Button variant="ghost" onClick={() => navigator.clipboard.writeText(state.saved.managementKey).then(() => { /* copied */ })}>
                {t('common.copied')}
              </Button>
            </div>
          </div>
          <div className="setting-row">
            <label>{t('settings.forwardKey')}</label>
            <div className="key-display">
              <Input type="password" value={state.saved.forwardKey} readOnly />
              <Button variant="ghost" onClick={() => navigator.clipboard.writeText(state.saved.forwardKey).then(() => { /* copied */ })}>
                {t('common.copied')}
              </Button>
            </div>
          </div>
          <div className="setting-row">
            <label>{t('settings.rotateManagementKey')}</label>
            <Button variant="secondary" onClick={async () => { try { const r = await host.rotateKey(); alert(t('settings.keyRotated', { key: r.key })) } catch (e) { alert(connectionError(e, t)) } }}>
              <RotateCcw size={16} /> {t('settings.rotate')}
            </Button>
          </div>
        </Card>
        <Card className="settings-card">
          <h2><ShieldCheck size={18} /> {t('settings.lan')}</h2>
          <div className="setting-row">
            <label>{t('settings.lanEnabled')}</label>
            <label className="toggle">
              <input type="checkbox" checked={state.draft.standaloneLanEnabled} onChange={e => update('standaloneLanEnabled', e.target.checked)} />
              <span className="toggle-slider" />
            </label>
          </div>
          <div className="setting-row">
            <label>{t('settings.lanPort')}</label>
            <Input type="number" min={0} max={65535} value={state.draft.standaloneLanPort} onChange={e => update('standaloneLanPort', Number(e.target.value) || 0)} />
          </div>
          <div className="setting-row">
            <label>{t('settings.lanKey')}</label>
            <div className="key-display">
              <Input type="password" value={state.saved.standaloneLanKey} readOnly />
              <Button variant="ghost" onClick={() => navigator.clipboard.writeText(state.saved.standaloneLanKey).then(() => { /* copied */ })}>
                {t('common.copied')}
              </Button>
            </div>
          </div>
        </Card>
        <Card className="settings-card">
          <h2><RefreshCw size={18} /> {t('settings.freeLaneExits')}</h2>
          <div className="setting-row">
            <span>{t('settings.activeExits', { count: laneExitLabels.length })}</span>
          </div>
          {laneExitLabels.length > 0 && (
            <div className="exit-list">
              {laneExitLabels.map(label => (
                <div key={label} className="exit-item"><span>{label}</span></div>
              ))}
            </div>
          )}
          <div className="setting-row">
            <Button variant="secondary" onClick={clearExits} disabled={clearingExits || laneExitLabels.length === 0}>
              <RefreshCw size={16} className={clearingExits ? 'spinning' : ''} />
              {clearingExits ? t('settings.clearing') : t('settings.clearExits')}
            </Button>
          </div>
          {exitNote && <div className="exit-note">{exitNote}</div>}
        </Card>
        <Card className="settings-card">
          <h2>{t('settings.dataDir')}</h2>
          <div className="setting-row">
            <code>{summary.dataDir}</code>
          </div>
        </Card>
      </div>
    </form>
  )
}