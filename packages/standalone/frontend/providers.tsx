import { useMemo, useRef, useState, useEffect } from 'react'
import { ArrowRight, Check, CircleAlert, FlaskConical, ListRestart, RefreshCw, Save, Search, Settings2, Trash2 } from 'lucide-react'
import { Badge, Button, Input, Switch } from './components/ui'
import { ProviderIcon } from './components/provider-icon'
import { WorkbenchDialog } from './components/workbench-dialog'
import { failureMessage, management, useManagementResource } from './management'
import { useReveal } from './motion/hooks'
import { useTranslation } from 'react-i18next'
import type { Host } from './types'

interface Provider {
  id: string; name: string; category: string; format: string; authKind: string
  baseUrl: string; modelCount: number; models?: string[]; notes: string
}
interface Configuration {
  enabled: boolean; hasKey: boolean; keyHint?: string; baseUrl: string; models: string[]
  lastTest?: { ok?: boolean; at?: number } | number
}
interface Directory { registry: Provider[]; configured: Record<string, Configuration> }
const connected = (provider: Provider, config?: Configuration) => !!config?.enabled && (config.hasKey || provider.authKind === 'none')
const modelList = (text: string) => [...new Set(text.split(/[\n,]+/).map(row => row.trim()).filter(Boolean))]
const endpoint = (url: string, t: (key: string) => string) => {
  try { const value = new URL(url); return value.host + value.pathname.replace(/\/$/, '') } catch { return url || t('providers.endpointNotSet') }
}

function ProviderEditor({ provider, configuration, onClose, onSaved, t }: {
  provider: Provider; configuration?: Configuration; onClose(): void; onSaved(): Promise<void>
  t: (key: string, options?: any) => string
}) {
  const [key, setKey] = useState('')
  const [baseUrl, setBaseUrl] = useState(configuration?.baseUrl || provider.baseUrl)
  const [models, setModels] = useState((configuration?.models ?? provider.models ?? []).join('\n'))
  const [enabled, setEnabled] = useState(configuration?.enabled ?? true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [saved, setSaved] = useState(!!configuration)
  const [hasKey, setHasKey] = useState(!!configuration?.hasKey)
  const [dirty, setDirty] = useState(false)
  const [removing, setRemoving] = useState(false)
  const live = useRef(true)
  const lock = useRef(false)
  useEffect(() => () => { live.current = false }, [])
  const change = (action: () => void) => { action(); setDirty(true); setStatus(''); setRemoving(false) }
  const run = async (action: string) => {
    if (lock.current) return
    lock.current = true
    setError(''); setStatus(''); setBusy(action)
    try {
      if (action === 'save') {
        const url = new URL(baseUrl.trim())
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error(t('providers.invalidUrl'))
        if (!key.trim() && !hasKey && provider.authKind !== 'none') throw new Error(t('providers.keyRequired'))
        await management('/providers/save', {
          providerId: provider.id, ...(key.trim() ? { apiKey: key.trim() } : {}),
          baseUrl: url.toString(), models: modelList(models), enabled,
        })
        if (!live.current) return
        setHasKey(hasKey || !!key.trim()); setKey(''); setSaved(true); setDirty(false); setStatus(t('providers.saved'))
      } else if (action === 'test') {
        const result = await management<{ ok?: boolean; success?: boolean; lastTest?: { ok?: boolean } }>('/providers/test', { providerId: provider.id })
        if (result.success === false || result.lastTest?.ok === false) throw new Error(t('providers.testFailed'))
        if (!live.current) return
        setStatus(result.ok === true || result.success === true || result.lastTest?.ok === true ? t('providers.testPassed') : t('providers.testAmbiguous'))
      } else if (action === 'discover') {
        const result = await management<{ models?: (string | { id: string })[]; configured?: Configuration; provider?: Configuration }>('/providers/discover', { providerId: provider.id })
        if (!live.current) return
        const discovered = result.models ?? result.configured?.models ?? result.provider?.models
        if (discovered) {
          setModels(discovered.map(row => typeof row === 'string' ? row : row.id).join('\n'))
          setDirty(true)
          setStatus(t('providers.discovered', { count: discovered.length }))
        } else setStatus(t('providers.discoverNoModels'))
      } else {
        await management('/providers/remove', { providerId: provider.id })
        if (!live.current) return
        setKey(''); await onSaved(); onClose(); return
      }
      await onSaved()
    } catch (reason) { if (live.current) setError(failureMessage(reason)) }
    finally { lock.current = false; if (live.current) setBusy('') }
  }

  return (
    <WorkbenchDialog title={t('providers.editorTitle', { name: provider.name })} onClose={onClose} busy={!!busy}>
      <div className="provider-editor">
        <div className="provider-header">
          <ProviderIcon provider={provider} size={32} />
          <div>
            <h2>{provider.name}</h2>
            <span className="provider-meta">{provider.category} · {provider.format} · {provider.authKind === 'none' ? t('providers.auth.none') : t('providers.auth.key')}</span>
          </div>
        </div>
        <div className="editor-form">
          <label>{t('providers.apiKey')}<Input type="password" placeholder={t('providers.keyPlaceholder')} value={key} onChange={e => { setKey(e.target.value); change(() => setDirty(true)) }} autoComplete="new-password" /></label>
          <label>{t('providers.baseUrl')}<Input placeholder={t('providers.urlPlaceholder')} value={baseUrl} onChange={e => { setBaseUrl(e.target.value); change(() => setDirty(true)) }} /></label>
          <label>{t('providers.models')}<textarea rows={6} placeholder={t('providers.modelsPlaceholder')} value={models} onChange={e => { setModels(e.target.value); change(() => setDirty(true)) }} /></label>
          <label className="switch-row">
            <Switch checked={enabled} onChange={e => { setEnabled(e.target.checked); change(() => setDirty(true)) }} />
            <span>{t('providers.enabled')}</span>
          </label>
        </div>
        <div className="editor-actions">
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button variant="secondary" onClick={() => run('test')} disabled={!!busy}><RefreshCw size={16} />{t('providers.test')}</Button>
          <Button variant="secondary" onClick={() => run('discover')} disabled={!!busy || !enabled}><ListRestart size={16} />{t('providers.discover')}</Button>
          <Button variant="danger" onClick={() => change(() => setRemoving(true))} disabled={!!busy || !saved}><Trash2 size={16} />{t('providers.remove')}</Button>
          <Button onClick={() => run('save')} disabled={!!busy || !dirty}><Save size={16} />{dirty ? t('common.save') : t('common.saved')}</Button>
        </div>
        {error && <div className="editor-error">{error}</div>}
        {status && <div className="editor-status">{status}</div>}
      </div>
    </WorkbenchDialog>
  )
}

function Providers({ active, host }: { active: boolean; host: Host }) {
  const { t } = useTranslation()
  const { data, refresh, busy } = useManagementResource<Directory>('/providers', { active, initial: { registry: [], configured: {} } })
  const [editing, setEditing] = useState<Provider | undefined>(undefined)
  const [message, setMessage] = useState('')

  const sync = async () => {
    await refresh()
    if (!activeRef.current) return
    setMessage(t('providers.synced'))
    setTimeout(() => { if (activeRef.current) setMessage('') }, 2000)
  }

  const providers = useMemo(() => data.registry.map(provider => ({
    ...provider,
    config: data.configured[provider.id],
    online: connected(provider, data.configured[provider.id]),
  })), [data])

  if (!active) return null
  const activeRef = { current: active }
  return <div className="providers-page">
    <header className="page-header"><h1><FlaskConical size={22} /> {t('providers.title')}</h1>
      <div className="page-header-actions">
        <Button variant="secondary" onClick={sync} disabled={busy}><RefreshCw size={16} className={busy ? 'spinning' : ''} />{t('providers.refresh')}</Button>
      </div></header>
    {message && <div className="notice notice-enter" role="status">{message}<button className="text-button" onClick={() => setMessage('')}>{t('common.close')}</button></div>}
    <div className="providers-grid">
      {providers.length === 0 ? <div className="empty-state">{t('providers.empty')}</div> : (
        <div className="providers-list">{providers.map(provider => (
          <div key={provider.id} className={`provider-card ${provider.online ? 'online' : 'offline'} ${provider.config?.enabled ? '' : 'disabled'}`}>
            <div className="provider-info">
              <ProviderIcon provider={provider} size={28} />
              <div>
                <h3>{provider.name}</h3>
                <span className="provider-meta">{provider.category} · {provider.format} · {provider.authKind === 'none' ? t('providers.auth.none') : t('providers.auth.key')}</span>
              </div>
            </div>
            <div className="provider-status">
              <span className={`status-badge ${provider.online ? 'online' : 'offline'}`}>{provider.online ? t('providers.status.online') : t('providers.status.offline')}</span>
              <span className="provider-meta">{provider.modelCount} {t('providers.models')}</span>
            </div>
            <div className="provider-actions">
              <Button variant="ghost" size="sm" onClick={() => setEditing(provider)}><Settings2 size={14} />{t('common.edit')}</Button>
              <Button variant="ghost" size="sm" onClick={async () => { try { await management('/providers/remove', { providerId: provider.id }); await sync() } catch (e) { alert(t('providers.deleteFailed', { error: e instanceof Error ? e.message : String(e) })) } }}><Trash2 size={14} />{t('common.delete')}</Button>
            </div>
          </div>
        ))}
        </div>
      )}
    </div>
    {editing && <ProviderEditor provider={editing} configuration={data.configured[editing.id]} onClose={() => setEditing(undefined)} onSaved={sync} t={t} />}
    {message && <div className="notice notice-enter" role="status">{message}<button className="text-button" onClick={() => setMessage('')}>{t('common.close')}</button></div>}
  </div>
}

const activeRef = { current: true }