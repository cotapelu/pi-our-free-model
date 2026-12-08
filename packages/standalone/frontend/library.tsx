import { useEffect, useRef, useState } from 'react'
import { Blocks, Check, ChevronDown, ChevronUp, CircleAlert, FileText, Layers3, Pencil, Play, Plus, RefreshCw, Save, Search, Terminal, Trash2, Users, WandSparkles } from 'lucide-react'
import { Badge, Button, Input, Switch } from './components/ui'
import { WorkbenchDialog } from './components/workbench-dialog'
import { failureMessage, management, useManagementResource } from './management'
import { useReveal } from './motion/hooks'
import { useTranslation } from 'react-i18next'

type ResourceKind = 'mcp' | 'prompt' | 'skill' | 'agent'
interface Resource { id: string; kind: ResourceKind; name: string; content: string; enabled: boolean }
interface ProfileClient { id: string; mode: 'gateway' | 'native'; model: string; cwd: string; executable: string }
interface Profile { id: string; name: string; clients: ProfileClient[] }
interface LibraryData { profiles: Profile[]; resources: Resource[] }
const kinds = [
  { id: 'mcp', name: 'MCP', icon: Blocks },
  { id: 'prompt', name: 'lib.prompt', icon: FileText },
  { id: 'skill', name: 'lib.skill', icon: WandSparkles },
  { id: 'agent', name: 'lib.agent', icon: Users },
] as const
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
const validName = (value: string) => !!value && value.length <= 80 && !/[\x00-\x1f\x7f<>:"/\\|?*]/.test(value)
  && !value.endsWith('.') && !value.includes('..') && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value)
  && !['__proto__', 'prototype', 'constructor'].includes(value)

function validateMcp(content: string, name: string, t: (key: string) => string) {
  let value: unknown
  try { value = JSON.parse(content) } catch { throw new Error(t('lib.mcp.invalidJson')) }
  if (!isObject(value)) throw new Error(t('lib.mcp.mustBeObject'))
  const wrapped = Object.hasOwn(value, 'mcpServers')
  if (wrapped && (Object.keys(value).length !== 1 || !isObject(value.mcpServers))) throw new Error(t('lib.mcp.serversObject'))
  const servers = wrapped ? Object.entries(value.mcpServers as Record<string, unknown>) : [[name, value] as const]
  if (!servers.length || servers.length > 64) throw new Error(t('lib.mcp.serverCount'))
  for (const [serverName, server] of servers) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(serverName) || !validName(serverName)) throw new Error(t('lib.mcp.serverName'))
    if (!isObject(server)) throw new Error(t('lib.mcp.serverMustBeObject'))
    if (Object.keys(server).some(key => !['type', 'command', 'args', 'env', 'cwd', 'url', 'httpUrl', 'headers'].includes(key))) throw new Error(t('lib.mcp.invalidField'))
    const stdio = Object.hasOwn(server, 'command')
    const remote = Object.hasOwn(server, 'url') || Object.hasOwn(server, 'httpUrl')
    if (stdio === remote || (Object.hasOwn(server, 'url') && Object.hasOwn(server, 'httpUrl'))) throw new Error(t('lib.mcp.oneType'))
    if (stdio) {
      if (typeof server.command !== 'string' || !server.command.trim()) throw new Error(t('lib.mcp.commandRequired'))
      if (server.type !== undefined && server.type !== 'stdio') throw new Error(t('lib.mcp.typeStdio'))
      if (server.args !== undefined && (!Array.isArray(server.args) || server.args.some(arg => typeof arg !== 'string'))) throw new Error(t('lib.mcp.argsArray'))
      if (Object.hasOwn(server, 'headers')) throw new Error(t('lib.mcp.headersOnlyHttp'))
    } else {
      if (['args', 'env', 'cwd'].some(key => Object.hasOwn(server, key))) throw new Error(t('lib.mcp.httpNoArgs'))
      if (server.type !== undefined && !['http', 'streamable-http', 'sse'].includes(String(server.type))) throw new Error(t('lib.mcp.typeInvalid'))
      try {
        const url = new URL(String(server.httpUrl ?? server.url))
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) throw new Error()
      } catch { throw new Error(t('lib.mcp.invalidUrl')) }
    }
    for (const field of ['env', 'headers']) {
      if (server[field] !== undefined && (!isObject(server[field]) || Object.values(server[field]).some(item => typeof item !== 'string'))) throw new Error(t('lib.mcp.fieldString', { field }))
    }
  }
}

function ResourceEditor({ resource, onClose, onSaved, t }: { resource?: Resource; onClose(): void; onSaved(): Promise<void>; t: (key: string) => string }) {
  const [kind, setKind] = useState<ResourceKind>(resource?.kind ?? 'mcp')
  const [name, setName] = useState(resource?.name ?? '')
  const [content, setContent] = useState(resource?.content ?? '')
  const [enabled, setEnabled] = useState(resource?.enabled ?? true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const live = useRef(true)
  useEffect(() => () => { live.current = false }, [])
  const submit = async () => {
    if (lock.current) return
    setError('')
    const trimmedName = name.trim()
    try {
      if (!validName(trimmedName)) throw new Error(t('lib.invalidName'))
      if (!content.trim()) throw new Error(t('lib.contentRequired'))
      if (new TextEncoder().encode(content).byteLength > 1024 * 1024) throw new Error(t('lib.contentTooLarge'))
      if (kind === 'mcp') validateMcp(content, trimmedName, t)
      lock.current = true; setBusy(true)
      await management('/library/resources/save', { ...(resource ? { id: resource.id } : {}), kind, name: trimmedName, content, enabled })
      if (!live.current) return
      await onSaved()
      if (live.current) onClose()
    } catch (reason) { if (live.current) setError(failureMessage(reason)) }
    finally { lock.current = false; if (live.current) setBusy(false) }
  }
  return <WorkbenchDialog title={resource ? t('lib.editTitle') : t('lib.createTitle')} busy={busy} onClose={onClose}>
    <form className="wb-form lib-editor" onSubmit={event => { event.preventDefault(); void submit() }}>
      <div className="wb-form-grid">
        <label>{t('lib.name')}<Input autoFocus required maxLength={80} value={name} disabled={busy} onChange={event => setName(event.target.value)} /></label>
        <label>{t('lib.kind')}<select aria-label={t('lib.kind')} value={kind} disabled={busy} onChange={event => setKind(event.target.value as ResourceKind)}>{kinds.map(row => <option value={row.id} key={row.id}>{t(row.name)}</option>)}</select></label>
      </div>
      <label>{t(kind === 'mcp' ? 'lib.mcpConfig' : 'lib.markdownContent')}
        <textarea aria-label={kind === 'mcp' ? t('lib.mcpConfig') : t('lib.markdownContent')} className="lib-content" rows={12} spellCheck={false} autoComplete="off" required value={content} disabled={busy}
          placeholder={kind === 'mcp' ? t('lib.mcpPlaceholder') : ''} onChange={event => setContent(event.target.value)} /></label>
      <div className="wb-form-switch"><span>{t('lib.enabled')}</span><Switch checked={enabled} disabled={busy} aria-label={t('lib.enabled')} onCheckedChange={setEnabled} /></div>
      {error && <p className="wb-error" role="alert"><CircleAlert size={15} />{error}</p>}
      <div className="wb-form-actions"><Button variant="outline" disabled={busy} onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" busy={busy}><Save size={15} />{t('lib.saveResource')}</Button></div>
    </form>
  </WorkbenchDialog>
}

function ProfileEditor({ profile, summary, onClose, onSaved, t }: { profile?: Profile; summary: Summary; onClose(): void; onSaved(): Promise<void>; t: (key: string) => string }) {
  const [name, setName] = useState(profile?.name ?? '')
  const [clients, setClients] = useState<{ executable: string; cwd: string; model: string; mode: 'gateway' | 'native' }[]>(profile?.clients ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const lock = useRef(false)
  const live = useRef(true)
  useEffect(() => () => { live.current = false }, [])
  const availableModels = useMemo(() => summary.catalog.filter(row => row.routable && !row.hiddenByUser && !row.hiddenByGroup), [summary.catalog])
  const submit = async () => {
    if (lock.current) return
    const trimmedName = name.trim()
    if (!trimmedName) { setError(t('lib.nameRequired')); return }
    lock.current = true; setBusy(true)
    try {
      const payload = { name: trimmedName, clients: clients.map(c => ({ executable: c.executable.trim(), cwd: c.cwd.trim(), model: c.model, mode: c.mode })) }
      await management('/library/profiles/save', { ...(profile ? { id: profile.id } : {}), ...payload })
      if (!live.current) return
      await onSaved()
      if (live.current) onClose()
    } catch (reason) { if (live.current) setError(failureMessage(reason)) }
    finally { lock.current = false; if (live.current) setBusy(false) }
  }
  return <WorkbenchDialog title={profile ? t('lib.editProfile') : t('lib.createProfile')} busy={busy} onClose={onClose}>
    <form className="wb-form lib-editor" onSubmit={event => { event.preventDefault(); void submit() }}>
      <label>{t('lib.profileName')}<Input autoFocus required maxLength={80} value={name} disabled={busy} onChange={event => setName(event.target.value)} /></label>
      <div className="lib-clients">
        {clients.map((client, idx) => (
          <div key={idx} className="lib-client-row">
            <Input placeholder={t('lib.executable')} value={client.executable} onChange={e => { const next = [...clients]; next[idx] = { ...next[idx], executable: e.target.value }; setClients(next) }} />
            <Input placeholder={t('lib.cwd')} value={client.cwd} onChange={e => { const next = [...clients]; next[idx] = { ...next[idx], cwd: e.target.value }; setClients(next) }} />
            <select value={client.model} onChange={e => { const next = [...clients]; next[idx] = { ...next[idx], model: e.target.value }; setClients(next) }}>
              <option value="">{t('lib.clientDefaultModel')}</option>
              {availableModels.map(row => <option key={row.id} value={row.id}>{row.name || row.id}</option>)}
            </select>
            <select value={client.mode} onChange={e => { const next = [...clients]; next[idx] = { ...next[idx], mode: e.target.value }; setClients(next) }}>
              <option value="gateway">{t('lib.gatewayMode')}</option>
              <option value="native">{t('lib.nativeMode')}</option>
            </select>
            <Button variant="ghost" size="sm" onClick={() => setClients(prev => prev.filter((_, i) => i !== idx))}><Trash2 size={14} /></Button>
          </div>
        ))}
        <Button variant="outline" size="sm" onClick={() => setClients(prev => [...prev, { executable: '', cwd: '', model: '', mode: 'gateway' }])}><Plus size={14} />{t('lib.addClient')}</Button>
      </div>
      {error && <p className="wb-error" role="alert"><CircleAlert size={15} />{error}</p>}
      <div className="wb-form-actions"><Button variant="outline" disabled={busy} onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" busy={busy}><Save size={15} />{t('lib.saveProfile')}</Button></div>
    </form>
  </WorkbenchDialog>
}

export function Library({ active, host, summary }: { active: boolean; host: Host; summary: Summary }) {
  const { t } = useTranslation()
  const { data, refresh, busy } = useManagementResource<LibraryData>('/library', { active, initial: { profiles: [], resources: [] } })
  const [editingResource, setEditingResource] = useState<Resource | undefined>(undefined)
  const [editingProfile, setEditingProfile] = useState<Profile | undefined>(undefined)
  const [message, setMessage] = useState('')

  const sync = async () => {
    await refresh()
    if (!activeRef.current) return
    setMessage(t('lib.synced'))
    setTimeout(() => { if (activeRef.current) setMessage('') }, 2000)
  }

  const resources = useMemo(() => data.resources.map(r => ({ ...r, kindLabel: t(kinds.find(k => k.id === r.kind)?.name ?? r.kind) })), [data.resources])

  if (!active) return null
  const activeRef = { current: active }
  return <div className="library-page">
    <header className="page-header"><h1><Layers3 size={22} /> {t('lib.title')}</h1>
      <div className="page-header-actions">
        <Button variant="secondary" onClick={sync} disabled={busy}><RefreshCw size={16} className={busy ? 'spinning' : ''} />{t('lib.refresh')}</Button>
        <Button onClick={() => setEditingResource(undefined)} disabled={busy}><Plus size={16} />{t('lib.addResource')}</Button>
        <Button onClick={() => setEditingProfile(undefined)} disabled={busy}><Plus size={16} />{t('lib.addProfile')}</Button>
      </div></header>
    {message && <div className="notice notice-enter" role="status">{message}<button className="text-button" onClick={() => setMessage('')}>{t('common.close')}</button></div>}
    <div className="library-grid">
      <section className="lib-section">
        <header className="section-header"><h2><Blocks size={18} /> {t('lib.resources')}</h2>
          <div className="section-actions">
            <Button variant="secondary" onClick={() => setEditingResource(undefined)} disabled={busy}><Plus size={14} />{t('lib.addResource')}</Button>
          </div></header>
        {data.resources.length === 0 ? <div className="empty-state">{t('lib.noResources')}</div> : (
          <ul className="lib-resource-list">{data.resources.map(resource => <li key={resource.id} className={`lib-resource ${!resource.enabled ? 'disabled' : ''}`}>
            <div className="lib-resource-info">
              <span className="lib-resource-kind">{t(kinds.find(k => k.id === resource.kind)?.name ?? resource.kind)}</span>
              <span className="lib-resource-name">{resource.name}</span>
            </div>
            <div className="lib-resource-actions">
              <Button variant="ghost" size="sm" onClick={() => setEditingResource(resource)}><Pencil size={14} />{t('common.edit')}</Button>
              <Button variant="ghost" size="sm" onClick={async () => { try { await management('/library/resources/remove', { id: resource.id }); await sync() } catch (e) { alert(t('lib.deleteFailed', { error: e instanceof Error ? e.message : String(e) })) } }}><Trash2 size={14} />{t('common.delete')}</Button>
            </div>
          </li>)}</ul>
        )}
      </section>
      <section className="lib-section">
        <header className="section-header"><h2><Users size={18} /> {t('lib.profiles')}</h2>
          <div className="section-actions">
            <Button variant="secondary" onClick={() => setEditingProfile(undefined)} disabled={busy}><Plus size={14} />{t('lib.addProfile')}</Button>
          </div></header>
        {data.profiles.length === 0 ? <div className="empty-state">{t('lib.noProfiles')}</div> : (
          <ul className="lib-profile-list">{data.profiles.map(profile => <li key={profile.id} className="lib-profile">
            <div className="lib-profile-info">
              <span className="lib-profile-name">{profile.name}</span>
              <span className="lib-profile-meta">{profile.clients.length} {t('lib.clients')}</span>
            </div>
            <div className="lib-profile-actions">
              <Button variant="ghost" size="sm" onClick={() => setEditingProfile(profile)}><Pencil size={14} />{t('common.edit')}</Button>
              <Button variant="ghost" size="sm" onClick={async () => { try { await management('/library/profiles/remove', { id: profile.id }); await sync() } catch (e) { alert(t('lib.deleteFailed', { error: e instanceof Error ? e.message : String(e) })) } }}><Trash2 size={14} />{t('common.delete')}</Button>
            </div>
          </li>)}</ul>
        )}
      </section>
    </div>
    {editingResource && <ResourceEditor resource={editingResource} onClose={() => setEditingResource(undefined)} onSaved={sync} t={t} />}
    {editingProfile && <ProfileEditor profile={editingProfile} summary={summary} onClose={() => setEditingProfile(undefined)} onSaved={sync} t={t} />}
    {message && <div className="notice notice-enter" role="status">{message}<button className="text-button" onClick={() => setMessage('')}>{t('common.close')}</button></div>}
  </div>
}

const activeRef = { current: true }