import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Check, ChevronDown, ChevronUp, CircleAlert, Clock3, FileJson, FolderSearch, KeyRound, Monitor, Play, Plus, RefreshCw, Save, Search, Square, Terminal, Trash2, Upload } from 'lucide-react'
import { Badge, Button, Input, Switch } from './components/ui'
import { ProviderIcon } from './components/provider-icon'
import { WorkbenchDialog } from './components/workbench-dialog'
import { failureMessage, management, useManagementResource } from './management'
import { useReveal } from './motion/hooks'
import { useTranslation } from 'react-i18next'
import type { Host, Summary } from './types'

interface Client {
  id: string; name: string; kind: 'cli' | 'desktop'; installed: boolean
  executable: string; cwd: string; model: string; mode: 'gateway' | 'native'
  running?: boolean; lastLaunchedAt?: number; error?: string; nativeOnly?: boolean
}
interface QuotaWindow {
  name: string; kind?: string; windowSeconds?: number; usedPercent?: number; remainingPercent?: number
  resetsAt?: number | string; limit?: number; remaining?: number
}
interface Account {
  id: string; provider: string; label: string; enabled: boolean; plan?: string; models: string[]
  quota?: { windows: QuotaWindow[]; fetchedAt?: number; checkedAt?: string; error?: string; state?: string; status?: string; plan?: string }
}
interface Workbench { clients: Client[]; accounts: Account[] }
interface Candidate { provider: string; label: string; available: boolean }
const splitModels = (text: string) => [...new Set(text.split(/[\n,]+/).map(value => value.trim()).filter(Boolean))]
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const dateLabel = (value?: number | string, t: (key: string) => string) => {
  if (value === undefined || value === '') return ''
  const date = new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value)
  return Number.isNaN(date.valueOf()) ? '' : date.toLocaleString('vi-VN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function ClientRow({ client, summary, index, onChanged, t }: { client: Client; summary: Summary; index: number; onChanged(): Promise<void>; t: (key: string) => string }) {
  const [expanded, setExpanded] = useState(false)
  const [executable, setExecutable] = useState(client.executable)
  const [cwd, setCwd] = useState(client.cwd)
  const [model, setModel] = useState(client.model)
  const [mode, setMode] = useState(client.mode)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const live = useRef(true)
  const lock = useRef(false)
  useEffect(() => () => { live.current = false }, [])
  const availableModels = useMemo(() => summary.catalog.filter(row => row.routable && !row.hiddenByUser && !row.hiddenByGroup), [summary.catalog])
  const dirty = executable !== client.executable || cwd !== client.cwd || model !== client.model || mode !== client.mode
  // 接入开关：magpie 的 agent 行只表达"是否接入"，落盘仍走同一个保存接口。
  // 关闭时不删配置，只把模型清空 —— 用户重新打开不需要再选一遍。
  const attached = client.mode === 'gateway' && !!model
  const toggle = async (next: boolean) => {
    if (lock.current) return
    lock.current = true; setBusy('attach'); setError(''); setStatus('')
    try {
      await management('/workbench/clients/save', {
        id: client.id,
        ...(next ? { mode: 'gateway', model: availableModels[0]?.id ?? '' } : { model: '' }),
      })
      if (live.current) { setStatus(next ? t('agents.attached') : t('agents.detached')); await onChanged() }
    } catch (reason) { if (live.current) setError(failureMessage(reason)) }
    finally { lock.current = false; if (live.current) setBusy('') }
  }
  const run = async (action: 'save' | 'launch' | 'stop') => {
    if (lock.current) return
    lock.current = true; setBusy(action); setError(''); setStatus('')
    try {
      if (action !== 'stop' && (dirty || action === 'save')) {
        if (!executable.trim()) throw new Error(t('agents.executableRequired'))
        await management('/workbench/clients/save', { id: client.id, executable: executable.trim(), cwd: cwd.trim(), model, mode })
      }
      if (action !== 'save') await management(`/workbench/clients/${action}`, { id: client.id })
      if (live.current) {
        setStatus(action === 'launch' ? t('agents.launchComplete') : action === 'stop' ? t('agents.stopComplete') : t('agents.saved'))
        await onChanged()
      }
    } catch (reason) { if (live.current) setError(failureMessage(reason)) }
    finally { lock.current = false; if (live.current) setBusy('') }
  }
  return <div className="wb-client" data-running={client.running ? 'true' : undefined} style={{ '--i': String(index) } as React.CSSProperties}>
    <div className="wb-client-row">
      <span className={`wb-app-icon ${client.kind === 'desktop' ? 'is-green' : ''}`}><ProviderIcon id={client.id} name={client.name} /></span>
      <div className="wb-client-name"><strong>{client.name}</strong><small>{client.kind === 'desktop' ? t('agents.desktopApp') : t('agents.cliClient')}<span> · </span>{client.running ? t('agents.running') : client.installed ? t('agents.detected') : t('agents.notDetected')}</small></div>
      <label className="wb-model-select"><span className="wb-sr-only">{t('agents.modelFor', { name: client.name })}</span><select value={model} disabled={!!busy || client.running || client.nativeOnly} onChange={event => { setModel(event.target.value); setStatus('') }}>
        <option value="">{mode === 'gateway' ? t('agents.selectGatewayModel') : t('agents.clientDefaultModel')}</option>
        {model && !availableModels.some(row => row.id === model) && <option value={model}>{model}（{t('agents.currentConfig')}）</option>}
        {availableModels.map(row => <option key={row.id} value={row.id}>{row.name || row.id}</option>)}
      </select></label>
      <Badge tone={client.running ? 'success' : 'neutral'} dot={!!client.running}>{client.running ? t('agents.running') : mode === 'gateway' ? t('agents.thirdPartyApi') : t('agents.nativeConfig')}</Badge>
      <div className="wb-client-actions">
        <Button variant="ghost" title={t('agents.launchSettings', { name: client.name })} aria-label={t('agents.launchSettings', { name: client.name })} aria-expanded={expanded} disabled={!!busy} onClick={() => setExpanded(!expanded)}>{expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</Button>
        {client.running ? <Button variant="outline" disabled={!!busy} busy={busy === 'stop'} onClick={() => void run('stop')}><Square size={13} />{t('agents.stop')}</Button>
          : <Button disabled={!!busy || !executable.trim() || (mode === 'gateway' && !model)} busy={busy === 'launch'} onClick={() => void run('launch')}><Play size={14} />{t('agents.launch')}</Button>}
        <Switch checked={attached} aria-label={t('agents.attachAria', { name: client.name })} disabled={!!busy || client.running || client.nativeOnly} onCheckedChange={next => void toggle(next)} />
      </div>
    </div>
    {expanded && <form className="wb-client-settings" onSubmit={event => { event.preventDefault(); void run('save') }}>
      <div className="wb-setting-row">
        <label>{t('agents.executable')}</label>
        <div className="wb-path-display"><span>{executable || t('agents.autoDetected')}</span></div>
      </div>
      <div className="wb-setting-row">
        <label>{t('agents.workingDir')}</label>
        <div className="wb-path-display"><span>{cwd || t('agents.autoDetected')}</span></div>
      </div>
      <div className="wb-setting-row">
        <label>{t('agents.gatewayModel')}</label>
        <select value={model} onChange={e => { setModel(e.target.value); setStatus('') }}>
          <option value="">{t('agents.selectGatewayModel')}</option>
          {model && !availableModels.some(row => row.id === model) && <option value={model}>{model}（{t('agents.currentConfig')}）</option>}
          {availableModels.map(row => <option key={row.id} value={row.id}>{row.name || row.id}</option>)}
        </select>
      </div>
      <div className="wb-setting-row">
        <label>{t('agents.mode')}</label>
        <select value={mode} onChange={e => { setMode(e.target.value); setStatus('') }}>
          <option value="gateway">{t('agents.gatewayMode')}</option>
          <option value="native">{t('agents.nativeMode')}</option>
        </select>
      </div>
      {status && <p className="wb-status">{status}</p>}
      {error && <p className="wb-error">{error}</p>}
      <div className="wb-client-actions-bottom">
        <Button type="submit" disabled={!!busy || !dirty}><Save size={16} />{t('common.save')}</Button>
      </div>
    </form>}
  </div>
}

function AccountRow({ account, index, onChanged, t }: { account: Account; index: number; onChanged(): Promise<void>; t: (key: string) => string }) {
  const [expanded, setExpanded] = useState(false)
  const [label, setLabel] = useState(account.label)
  const [enabled, setEnabled] = useState(account.enabled)
  const [models, setModels] = useState(account.models.join('\n'))
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const live = useRef(true)
  const lock = useRef(false)
  useEffect(() => () => { live.current = false }, [])
  const dirty = label !== account.label || enabled !== account.enabled || models !== account.models.join('\n')
  const run = async (action: 'save' | 'remove') => {
    if (lock.current) return
    lock.current = true; setBusy(action); setError(''); setStatus('')
    try {
      if (action === 'save') {
        await management('/workbench/accounts/save', { id: account.id, label: label.trim(), enabled, models: models.split(/[\n,]+/).map(v => v.trim()).filter(Boolean) })
        if (live.current) { setStatus(t('agents.accountSaved')); await onChanged() }
      } else {
        await management('/workbench/accounts/remove', { id: account.id })
        if (live.current) { setStatus(t('agents.accountRemoved')); await onChanged() }
      }
    } catch (reason) { if (live.current) setError(failureMessage(reason)) }
    finally { lock.current = false; if (live.current) setBusy('') }
  }
  const quota = account.quota
  return <div className="wb-account" data-enabled={account.enabled ? 'true' : undefined} style={{ '--i': String(index) } as React.CSSProperties}>
    <div className="wb-account-row">
      <span className="wb-account-icon"><KeyRound size={20} /></span>
      <div className="wb-account-name"><strong>{account.label}</strong><small>{account.provider} · {account.plan || '未知方案'}<span> · </span>{account.enabled ? t('agents.enabled') : t('agents.disabled')}</small></div>
      <Badge tone={quota?.state === 'ok' ? 'success' : quota?.error ? 'danger' : 'neutral'} dot={quota?.state === 'ok'}>{quota?.state === 'ok' ? t('agents.quota.ok') : quota?.error ? t('agents.quota.error') : quota?.state === 'rate_limited' ? t('agents.quota.rateLimited') : quota?.status ? t('agents.quota.' + quota.status) : t('agents.quota.unknown')}</Badge>
      <div className="wb-account-actions">
        <Button variant="ghost" aria-expanded={expanded} disabled={!!busy} onClick={() => setExpanded(!expanded)}>{expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</Button>
        <Button variant="ghost" size="sm" disabled={!!busy} onClick={() => { void management('/workbench/accounts/fetch-quota', { id: account.id }).then(() => onChanged()).catch(e => setError(failureMessage(e))) }}><RefreshCw size={13} />{t('agents.fetchQuota')}</Button>
        <Button variant="danger" size="sm" disabled={!!busy} onClick={() => { if (confirm(t('agents.confirmRemove', { label: account.label }))) void run('remove') }}><Trash2 size={13} />{t('common.remove')}</Button>
      </div>
    </div>
    {expanded && <form className="wb-account-settings" onSubmit={e => { e.preventDefault(); void run('save') }}>
      <div className="wb-setting-row">
        <label>{t('agents.accountLabel')}</label>
        <Input required maxLength={120} value={label} onChange={e => setLabel(e.target.value)} />
      </div>
      <div className="wb-setting-row">
        <label className="switch-row"><Switch checked={enabled} onChange={e => setEnabled(e.target.checked)} />{t('agents.enabled')}</label>
      </div>
      <div className="wb-setting-row">
        <label>{t('agents.accountModels')}</label>
        <textarea rows={4} placeholder={t('agents.modelsPlaceholder')} value={models} onChange={e => setModels(e.target.value)} />
      </div>
      <div className="wb-quota-display">
        {account.quota?.windows?.map((window, idx) => (
          <div key={idx} className="wb-quota-window">
            <span className="wb-quota-name">{window.name || window.kind || t('agents.quota.window')}</span>
            {window.limit != null && window.remaining != null && <span className="wb-quota-usage">{t('agents.quota.used', { used: window.limit - window.remaining, limit: window.limit })}</span>}
            {window.usedPercent != null && <span className="wb-quota-percent">{Math.round(window.usedPercent)}%</span>}
            {window.resetsAt && <span className="wb-quota-reset">{t('agents.quota.resetsAt', { date: dateLabel(window.resetsAt, t) })}</span>}
          </div>
        ))}
        {account.quota?.error && <div className="wb-quota-error">{account.quota.error}</div>}
        {account.quota?.checkedAt && <div className="wb-quota-checked">{t('agents.quota.checkedAt', { date: dateLabel(account.quota.checkedAt, t) })}</div>}
      </div>
      {status && <p className="wb-status">{status}</p>}
      {error && <p className="wb-error">{error}</p>}
      <div className="wb-account-actions-bottom">
        <Button type="submit" disabled={!!busy || !dirty}><Save size={16} />{t('common.save')}</Button>
        <Button variant="danger" onClick={() => { if (confirm(t('agents.confirmRemove', { label: account.label }))) void run('remove') }} disabled={!!busy}><Trash2 size={16} />{t('common.remove')}</Button>
      </div>
    </form>}
  </div>
}

function ClientCandidateRow({ candidate, t }: { candidate: Candidate; t: (key: string) => string }) {
  return <div className="wb-candidate" data-available={candidate.available ? 'true' : undefined}>
    <div className="wb-candidate-info">
      <ProviderIcon id={candidate.provider} name={candidate.label} size={28} />
      <div><strong>{candidate.label}</strong><small>{candidate.provider}</small></div>
    </div>
    <Badge tone={candidate.available ? 'success' : 'neutral'}>{candidate.available ? t('agents.available') : t('agents.unavailable')}</Badge>
  </div>
}

function ClientEditor({ candidate, summary, onClose, onSaved, t }: { candidate: Candidate; summary: Summary; onClose(): void; onSaved(): Promise<void>; t: (key: string) => string }) {
  const [executable, setExecutable] = useState('')
  const [cwd, setCwd] = useState('')
  const [model, setModel] = useState('')
  const [mode, setMode] = useState<'gateway' | 'native'>('gateway')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const live = useRef(true)
  const lock = useRef(false)
  useEffect(() => () => { live.current = false }, [])
  const availableModels = useMemo(() => summary.catalog.filter(row => row.routable && !row.hiddenByUser && !row.hiddenByGroup), [summary.catalog])
  const run = async (action: 'save') => {
    if (lock.current) return
    lock.current = true; setBusy(action); setError(''); setStatus('')
    try {
      if (!executable.trim()) throw new Error(t('agents.executableRequired'))
      await management('/workbench/clients/save', {
        provider: candidate.provider,
        executable: executable.trim(),
        cwd: cwd.trim(),
        model,
        mode,
      })
      if (live.current) { setStatus(t('agents.added')); await onSaved() }
    } catch (reason) { if (live.current) setError(failureMessage(reason)) }
    finally { lock.current = false; if (live.current) setBusy('') }
  }
  return (
    <WorkbenchDialog title={t('agents.addClientTitle', { label: candidate.label })} onClose={onClose} busy={!!busy}>
      <div className="wb-editor">
        <div className="wb-editor-header">
          <ProviderIcon id={candidate.provider} name={candidate.label} size={32} />
          <div><h2>{candidate.label}</h2><small>{candidate.provider}</small></div>
        </div>
        <div className="wb-editor-form">
          <label>{t('agents.executable')}<Input placeholder={t('agents.executablePlaceholder')} value={executable} onChange={e => setExecutable(e.target.value)} autoComplete="off" /></label>
          <label>{t('agents.workingDir')}<Input placeholder={t('agents.workingDirPlaceholder')} value={cwd} onChange={e => setCwd(e.target.value)} autoComplete="off" /></label>
          <label>{t('agents.gatewayModel')}<select value={model} onChange={e => setModel(e.target.value)}><option value="">{t('agents.selectGatewayModel')}</option>{availableModels.map(row => <option key={row.id} value={row.id}>{row.name || row.id}</option>)}</select></label>
          <label>{t('agents.mode')}<select value={mode} onChange={e => setMode(e.target.value as 'gateway' | 'native')}>{['gateway', 'native'].map(m => <option key={m} value={m}>{m === 'gateway' ? t('agents.gatewayMode') : t('agents.nativeMode')}</option>)}</select></label>
        </div>
        {status && <p className="wb-status">{status}</p>}
        {error && <p className="wb-error">{error}</p>}
        <div className="wb-editor-actions">
          <Button variant="ghost" onClick={onClose} disabled={!!busy}>{t('common.cancel')}</Button>
          <Button onClick={() => run('save')} disabled={!!busy || !executable.trim()}><Save size={16} />{t('common.add')}</Button>
        </div>
      </div>
    </WorkbenchDialog>
  )
}

function AccountEditor({ provider, label, onClose, onSaved, t }: { provider: string; label: string; onClose(): void; onSaved(): Promise<void>; t: (key: string) => string }) {
  const [id, setId] = useState('')
  const [models, setModels] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const live = useRef(true)
  const lock = useRef(false)
  useEffect(() => () => { live.current = false }, [])
  const run = async (action: 'save') => {
    if (lock.current) return
    lock.current = true; setBusy(action); setError(''); setStatus('')
    try {
      await management('/workbench/accounts/save', { provider, id: id.trim() || undefined, label: label.trim(), models: id.trim() ? models.split(/[\n,]+/).map(v => v.trim()).filter(Boolean) : [], enabled })
      if (live.current) { setStatus(t('agents.accountAdded')); await onSaved() }
    } catch (reason) { if (live.current) setError(failureMessage(reason)) }
    finally { lock.current = false; if (live.current) setBusy('') }
  }
  return (
    <WorkbenchDialog title={t('agents.addAccountTitle', { label })} onClose={onClose} busy={!!busy}>
      <div className="wb-editor">
        <div className="wb-editor-header">
          <ProviderIcon id={provider} name={label} size={32} />
          <div><h2>{label}</h2><small>{provider}</small></div>
        </div>
        <div className="wb-editor-form">
          <label>{t('agents.accountId')}<Input placeholder={t('agents.accountIdPlaceholder')} value={id} onChange={e => setId(e.target.value)} /></label>
          <label>{t('agents.accountModels')}<textarea rows={4} placeholder={t('agents.modelsPlaceholder')} value={models} onChange={e => setModels(e.target.value)} /></label>
          <label className="switch-row"><Switch checked={enabled} onChange={e => setEnabled(e.target.checked)} />{t('agents.enabled')}</label>
        </div>
        {status && <p className="wb-status">{status}</p>}
        {error && <p className="wb-error">{error}</p>}
        <div className="wb-editor-actions">
          <Button variant="ghost" onClick={onClose} disabled={!!busy}>{t('common.cancel')}</Button>
          <Button onClick={() => run('save')} disabled={!!busy || !id.trim()}><Save size={16} />{t('common.add')}</Button>
        </div>
      </div>
    </WorkbenchDialog>
  )
}

export function Agents({ active, host, summary }: { active: boolean; host: Host; summary: Summary }) {
  const { t } = useTranslation()
  const { data, refresh, busy } = useManagementResource<Workbench>('/workbench', { active, initial: { clients: [], accounts: [] } })
  const [creatingClient, setCreatingClient] = useState<Candidate | undefined>(undefined)
  const [creatingAccount, setCreatingAccount] = useState<{ provider: string; label: string } | undefined>(undefined)
  const [message, setMessage] = useState('')

  const sync = async () => {
    await refresh()
    if (!activeRef.current) return
    setMessage(t('agents.synced'))
    setTimeout(() => { if (activeRef.current) setMessage('') }, 2000)
  }

  const candidates = useMemo(() => {
    const providers = summary.catalog.map(m => m.provider).filter((v, i, a) => a.indexOf(v) === i)
    return providers.map(provider => {
      const label = providers.find(p => p === provider) ?? provider
      return { provider, label, available: summary.catalog.some(m => m.provider === provider && m.routable) }
    })
  }, [summary.catalog])

  if (!active) return null
  const activeRef = { current: active }
  return <div className="agents-page">
    <header className="page-header"><h1><Monitor size={22} /> {t('agents.title')}</h1>
      <div className="page-header-actions">
        <Button variant="secondary" onClick={sync} disabled={busy}><RefreshCw size={16} className={busy ? 'spinning' : ''} />{t('agents.refresh')}</Button>
        <Button onClick={() => setCreatingClient(candidates[0])} disabled={busy || candidates.length === 0}><Plus size={16} />{t('agents.addClient')}</Button>
      </div></header>
    {message && <div className="notice notice-enter" role="status">{message}<button className="text-button" onClick={() => setMessage('')}>{t('common.close')}</button></div>}
    <div className="agents-grid">
      <section className="agents-section">
        <header className="section-header"><h2><Monitor size={18} /> {t('agents.clients')}</h2>
          <div className="section-actions">
            <Button variant="secondary" onClick={() => setCreatingClient(candidates.find(c => c.available))} disabled={busy || !candidates.some(c => c.available)}><Plus size={14} />{t('agents.addClient')}</Button>
          </div></header>
        {data.clients.length === 0 ? <div className="empty-state">{t('agents.noClients')}</div> : (
          <div className="wb-client-list">{data.clients.map((client, idx) => <ClientRow key={client.id} client={client} summary={summary} index={idx} onChanged={sync} t={t} />)}</div>
        )}
        {creatingClient && <ClientEditor candidate={creatingClient} summary={summary} onClose={() => setCreatingClient(undefined)} onSaved={sync} t={t} />}
      </section>
      <section className="agents-section">
        <header className="section-header"><h2><KeyRound size={18} /> {t('agents.accounts')}</h2>
          <div className="section-actions">
            <Button variant="secondary" onClick={() => setCreatingAccount({ provider: 'opencode', label: 'OpenCode' })} disabled={busy}><Plus size={14} />{t('agents.addAccount')}</Button>
          </div></header>
        {data.accounts.length === 0 ? <div className="empty-state">{t('agents.noAccounts')}</div> : (
          <div className="wb-account-list">{data.accounts.map((account, idx) => <AccountRow key={account.id} account={account} index={idx} onChanged={sync} t={t} />)}</div>
        )}
        {creatingAccount && <AccountEditor provider={creatingAccount.provider} label={creatingAccount.label} onClose={() => setCreatingAccount(undefined)} onSaved={sync} t={t} />}
      </section>
    </div>
    {message && <div className="notice notice-enter" role="status">{message}<button className="text-button" onClick={() => setMessage('')}>{t('common.close')}</button></div>}
  </div>
}

const activeRef = { current: true }