import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { AlertCircle, Boxes, Check, Download, ExternalLink, Eye, Loader2, Lock, Network, Puzzle, RefreshCw, Search, ShieldAlert, ShieldCheck, Trash2, Upload, X } from 'lucide-react'
import { Button } from './components/ui'
import { useTranslation } from 'react-i18next'
import type { Host, PluginPage, PluginRecord, PluginRegistryEntry, PluginUpdate, RegistryMeta, Summary } from './types'

interface Marketplace {
  installed: PluginRecord[]
  registry: { generatedAt: string; plugins: PluginRegistryEntry[] } | null
  registryError: string
  pages: PluginPage[]
  audit: { at: string; action: string; id: string; version?: string; enabled?: boolean; key?: string }[]
  updates?: PluginUpdate[]
  registryMeta?: RegistryMeta
  settings: { developerPlugins: boolean; autoUpdateExtensions: boolean }
}

type Tab = 'installed' | 'discover' | 'builtin'
type KindFilter = 'all' | 'channel' | 'enhancement' | 'page'

const KIND_LABEL: Record<string, string> = {
  channel: 'plugins.kind.channel',
  enhancement: 'plugins.kind.enhancement',
  page: 'plugins.kind.page',
  bundle: 'plugins.kind.bundle',
}

const AUDIT_LABEL: Record<string, string> = {
  install: 'plugins.audit.install',
  'install-local': 'plugins.audit.installLocal',
  uninstall: 'plugins.audit.uninstall',
  'set-enabled': 'plugins.audit.toggle',
  config: 'plugins.audit.config',
  secret: 'plugins.audit.secret',
  'self-test': 'plugins.audit.selfTest',
  'registry-refresh': 'plugins.audit.registryRefresh',
  'auto-update': 'plugins.audit.autoUpdate',
}

function kindLabel(record: { kinds?: string[]; kind?: string }, t: (key: string) => string): string {
  const kinds = record.kinds ?? []
  if (kinds.includes('channel') && kinds.includes('page')) return t('plugins.kind.channelAndPage')
  if (kinds.includes('enhancement') && kinds.includes('page')) return t('plugins.kind.enhancementAndPage')
  return t(KIND_LABEL[kinds[0] ?? record.kind ?? ''] ?? 'plugins.kind.default')
}

function kindOf(record: { kinds?: string[]; kind?: string; type?: string }): KindFilter {
  const kinds = record.kinds ?? []
  if (kinds.includes('channel')) return 'channel'
  if (kinds.includes('enhancement')) return 'enhancement'
  if (kinds.includes('page')) return 'page'
  const type = record.type ?? record.kind ?? ''
  return type === 'channel' || type === 'enhancement' || type === 'page' ? type : 'all'
}

function stateLabel(state: string, t: (key: string) => string): string {
  return ({ ready: t('plugins.state.ready'), starting: t('plugins.state.starting'), stopped: t('plugins.state.stopped'), disabled: t('plugins.state.disabled'), pending: t('plugins.state.pending'), failed: t('plugins.state.failed') } as Record<string, string>)[state] ?? state
}

function permissionsText(record: { permissions?: { network?: string[]; secrets?: string[]; storage?: boolean } }, t: (key: string) => string): string {
  const permissions = record.permissions ?? {}
  const parts = []
  if ((permissions.network ?? []).length > 0) parts.push(t('plugins.permissions.network', { count: permissions.network?.length }))
  if ((permissions.secrets ?? []).length > 0) parts.push(t('plugins.permissions.secrets', { count: permissions.secrets?.length }))
  if (permissions.storage === true) parts.push(t('plugins.permissions.storage'))
  return parts.length === 0 ? t('plugins.permissions.none') : parts.join(' · ')
}

function permissionList(record: { permissions?: { network?: string[]; secrets?: string[]; storage?: boolean } }, t: (key: string) => string): string[] {
  const permissions = record.permissions ?? {}
  const rows: string[] = []
  for (const origin of permissions.network ?? []) rows.push(t('plugins.permissions.networkItem', { origin }))
  for (const key of permissions.secrets ?? []) rows.push(t('plugins.permissions.secretItem', { key }))
  if (permissions.storage === true) rows.push(t('plugins.permissions.storageDesc'))
  return rows
}

function defaultsOf(record: PluginRecord): Record<string, unknown> {
  const values: Record<string, unknown> = {}
  for (const field of record.config) values[field.key] = field.default
  return { ...values, ...record.values }
}

/** 签名市场的封面横幅。服务端按摘要校验字节；加载失败只是没有横幅，卡片照常。
 *  字节到位后淡入 —— 一张慢图不应该把卡片骨架撕开一个洞。 */
function PluginCover({ id, kind }: { id: string; kind: string }) {
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  if (failed) return null
  return <div className={`plugin-cover ${kind}${loaded ? ' loaded' : ''}`}>
    <img src={`/api/management/plugins/cover?id=${encodeURIComponent(id)}`} alt="" loading="lazy" decoding="async"
      onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />
  </div>
}

/** soak 倒计时的一句话：就绪的更新与仍在窗口里的更新读法不同。 */
function soakHint(update: PluginUpdate | undefined, t: (key: string) => string): string {
  if (update === undefined) return ''
  if (update.ready) return t('plugins.soakReady')
  const hours = Math.max(1, Math.ceil(update.soakRemainingMs / 3_600_000))
  return t('plugins.soakRemaining', { hours })
}

function pluginNotice(t: (key: string) => string): string {
  return t('plugins.notice', { source: 'magpie-community', url: 'github.com/magpie-community/plugins' })
}

function PluginSource({ active, data, t }: { active: number; data: Marketplace; t: (key: string) => string }) {
  if (active === 0) return null
  const zh = /^zh/i.test(navigator.language)
  const text = zh ? t('plugins.noticeZh') : t('plugins.noticeEn')
  return <p className="ofm-plugin-source" role="note">{text}</p>
}

function PluginEditor({ record, data, onClose, onSaved, t }: { record: PluginRecord; data: Marketplace; onClose(): void; onSaved(): Promise<void>; t: (key: string) => string }) {
  const [config, setConfig] = useState(defaultsOf(record))
  const [models, setModels] = useState((record.models ?? []).join('\n'))
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [saved, setSaved] = useState(!!record.id)
  const [dirty, setDirty] = useState(false)
  const [removing, setRemoving] = useState(false)
  const live = useRef(true)
  const lock = useRef(false)
  useEffect(() => () => { live.current = false }, [])
  const change = (action: () => void) => { action(); setDirty(true); setStatus(''); setRemoving(false) }
  const run = async (action: string) => {
    if (lock.current) return
    lock.current = true; setBusy(action); setError(''); setStatus('')
    try {
      if (action === 'save') {
        await management('/plugins/save', { id: record.id, ...config, models: models.split(/[\n,]+/).map(v => v.trim()).filter(Boolean) })
        if (!live.current) return
        setSaved(true); setDirty(false); setStatus(t('plugins.saved'))
      } else if (action === 'self-test') {
        const result = await management<{ ok?: boolean; message?: string }>('/plugins/self-test', { id: record.id })
        if (!live.current) return
        setStatus(result.ok === true ? t('plugins.selfTestPass', { message: result.message }) : t('plugins.selfTestFail', { message: result.message }))
      } else if (action === 'discover') {
        const result = await management<{ models?: (string | { id: string })[] }>('/plugins/discover', { id: record.id })
        if (!live.current) return
        const discovered = result.models
        if (discovered) {
          setModels(discovered.map(row => typeof row === 'string' ? row : row.id).join('\n'))
          setDirty(true)
          setStatus(t('plugins.discovered', { count: discovered.length }))
        } else setStatus(t('plugins.discoverNoModels'))
      } else {
        await management('/plugins/remove', { id: record.id })
        if (!live.current) return
        await onSaved(); onClose(); return
      }
      await onSaved()
    } catch (reason) { if (live.current) setError(failureMessage(reason)) }
    finally { lock.current = false; if (live.current) setBusy('') }
  }

  return (
    <WorkbenchDialog title={t('plugins.editorTitle', { name: record.name })} onClose={onClose} busy={!!busy}>
      <div className="plugin-editor">
        <div className="plugin-header">
          <ProviderIcon provider={record} size={32} />
          <div><h2>{record.name}</h2><span className="plugin-meta">{t('plugins.kind.' + (record.kind ?? 'unknown'))} · {record.source === 'local' ? t('plugins.source.local') : t('plugins.source.remote')}</span></div>
        </div>
        <div className="editor-form">
          <label>{t('plugins.config')}<textarea rows={6} placeholder={t('plugins.configPlaceholder')} value={JSON.stringify(config, null, 2)} onChange={e => { try { const v = JSON.parse(e.target.value); setConfig(v); setDirty(true) } catch { setDirty(true) } }} /></label>
          <label>{t('plugins.models')}<textarea rows={6} placeholder={t('plugins.modelsPlaceholder')} value={models} onChange={e => { setModels(e.target.value); setDirty(true) }} /></label>
          <label className="switch-row"><Switch checked={record.enabled} onChange={e => { setConfig(prev => ({ ...prev, enabled: e.target.checked })); setDirty(true) }} />{t('plugins.enabled')}</label>
        </div>
        <div className="editor-actions">
          <Button variant="ghost" onClick={onClose} disabled={!!busy}>{t('common.cancel')}</Button>
          <Button variant="secondary" onClick={() => run('self-test')} disabled={!!busy}><RefreshCw size={16} />{t('plugins.selfTest')}</Button>
          <Button variant="secondary" onClick={() => run('discover')} disabled={!!busy || !record.enabled}><ListRestart size={16} />{t('plugins.discover')}</Button>
          <Button variant="danger" onClick={() => change(() => setRemoving(true))} disabled={!!busy || !saved}><Trash2 size={16} />{t('plugins.remove')}</Button>
          <Button onClick={() => run('save')} disabled={!!busy || !dirty}><Save size={16} />{dirty ? t('common.save') : t('common.saved')}</Button>
        </div>
        {error && <div className="editor-error">{error}</div>}
        {status && <div className="editor-status">{status}</div>}
      </div>
    </WorkbenchDialog>
  )
}

function Plugins({ summary, host, active }: { summary: Summary; host: Host; active: boolean }) {
  const { t } = useTranslation()
  const { data, refresh, busy } = useManagementResource<Marketplace>('/plugins', { active, initial: { installed: [], registry: null, registryError: '', pages: [], audit: [], settings: { developerPlugins: false, autoUpdateExtensions: false } } })
  const [creating, setCreating] = useState<PluginRecord | undefined>(undefined)
  const [editing, setEditing] = useState<PluginRecord | undefined>(undefined)
  const [message, setMessage] = useState('')
  const [tab, setTab] = useState<Tab>('installed')
  const [kindFilter, setKindFilter] = useState<KindFilter>('all')
  const [search, setSearch] = useState('')
  const [notice, setNotice] = useState('')
  const activeRef = useRef(true)

  const sync = async () => {
    await refresh()
    if (!activeRef.current) return
    setMessage(t('plugins.synced'))
    setTimeout(() => { if (activeRef.current) setMessage('') }, 2000)
  }

  const plugins = useMemo(() => data.registry?.plugins?.map(entry => ({
    ...entry,
    config: data.configured?.[entry.id],
    installed: data.installed.some(inst => inst.id === entry.id),
    update: data.updates?.find(u => u.id === entry.id),
    kindLabel: t('plugins.kind.' + (entry.kind ?? 'unknown')),
  })) ?? [], [data])

  if (!active) return null
  return <div className="plugins-page">
    <header className="page-header"><h1><Puzzle size={22} /> {t('plugins.title')}</h1>
      <div className="page-header-actions">
        <Button variant="secondary" onClick={sync} disabled={busy}><RefreshCw size={16} className={busy ? 'spinning' : ''} />{t('plugins.refresh')}</Button>
      </div></header>
    {message && <div className="notice notice-enter" role="status">{message}<button className="text-button" onClick={() => setMessage('')}>{t('common.close')}</button></div>}
    <div className="plugins-grid">
      <div className="plugins-list">
        <div className="plugins-tabs" role="tablist">
          {(['installed', 'discover', 'builtin'] as Tab[]).map(tab => <button key={tab} role="tab" aria-selected={tab === tab} className={tab === tab ? 'active' : ''} onClick={() => setTab(tab)}>{t(`plugins.tab.${tab}`)}</button>)}
        </div>
        <div className="plugins-filter">
          <Input placeholder={t('plugins.searchPlaceholder')} value={search} onChange={e => setSearch(e.target.value)} className="search-input" />
          <select value={kindFilter} onChange={e => setKindFilter(e.target.value as KindFilter)}>
            <option value="all">{t('plugins.filter.all')}</option>
            <option value="channel">{t('plugins.filter.channel')}</option>
            <option value="enhancement">{t('plugins.filter.enhancement')}</option>
            <option value="page">{t('plugins.filter.page')}</option>
          </select>
        </div>
        {tab === 'installed' && (
          <div className="installed-list">
            {plugins.filter(p => p.installed).length === 0 ? <div className="empty-state">{t('plugins.noInstalled')}</div> : (
              <div className="plugins-list-inner">{plugins.filter(p => p.installed).map(record => (
                <div key={record.id} className={`plugin-card ${record.config?.enabled ? '' : 'disabled'} ${record.source === 'local' ? 'local' : ''}`}>
                  <div className="plugin-info">
                    <ProviderIcon provider={record} size={28} />
                    <div>
                      <h3>{record.name}</h3>
                      <span className="plugin-meta">{t('plugins.kind.' + (record.kind ?? 'unknown'))} · {record.source === 'local' ? t('plugins.source.local') : t('plugins.source.remote')}</span>
                    </div>
                  </div>
                  <div className="plugin-status">
                    <span className={`status-badge ${record.config?.enabled ? 'online' : 'offline'}`}>{record.config?.enabled ? t('plugins.status.enabled') : t('plugins.status.disabled')}</span>
                    <span className="plugin-meta">{record.modelCount ?? 0} {t('plugins.models')}</span>
                  </div>
                  <div className="plugin-actions">
                    <Button variant="ghost" size="sm" onClick={() => setEditing(record)}><Settings2 size={14} />{t('common.edit')}</Button>
                    <Button variant="ghost" size="sm" onClick={async () => { try { await management('/plugins/remove', { id: record.id }); await sync() } catch (e) { alert(t('plugins.deleteFailed', { error: e instanceof Error ? e.message : String(e) })) } }}><Trash2 size={14} />{t('common.remove')}</Button>
                  </div>
                </div>
              ))}</div>
            )}
        )}
        {tab === 'discover' && (
          <div className="discover-list">
            {data.registryError ? <div className="registry-error">{t('plugins.registryError', { error: data.registryError })}</div> : null}
            {plugins.filter(p => !p.installed && (kindFilter === 'all' || p.kind === kindFilter) && `${p.id} ${p.name} ${p.author}`.toLowerCase().includes(search.toLowerCase())).length === 0 ? <div className="empty-state">{search || kindFilter !== 'all' ? t('plugins.noMatches') : t('plugins.noMarket')}</div> : (
              <div className="plugins-list-inner">{plugins.filter(p => !p.installed && (kindFilter === 'all' || p.kind === kindFilter) && `${p.id} ${p.name} ${p.author}`.toLowerCase().includes(search.toLowerCase())).map(record => (
                <div key={record.id} className={`plugin-card ${record.source === 'local' ? 'local' : ''}`}>
                  <div className="plugin-info">
                    <ProviderIcon provider={record} size={28} />
                    <div>
                      <h3>{record.name}</h3>
                      <span className="plugin-meta">{t('plugins.kind.' + (record.kind ?? 'unknown'))} · {record.author || t('plugins.unknownAuthor')}</span>
                    </div>
                  </div>
                  <div className="plugin-status">
                    <span className="plugin-meta">{record.modelCount ?? 0} {t('plugins.models')}</span>
                    {record.pages?.length && <span className="plugin-meta">{record.pages.length} {t('plugins.pages')}</span>}
                  </div>
                  <div className="plugin-actions">
                    <Button variant="ghost" size="sm" onClick={() => { if (record.installable) setEditing(record); else setNotice(t('plugins.installableNotice')) }} disabled={!record.installable}><Download size={14} />{record.installable ? t('plugins.install') : t('plugins.installable')}</Button>
                  </div>
                </div>
              ))}</div>
            )}
        )}
        {tab === 'builtin' && (
          <div className="builtin-list">
            {data.installed.filter(i => i.builtin).length === 0 ? <div className="empty-state">{t('plugins.noBuiltin')}</div> : (
              <div className="plugins-list-inner">{data.installed.filter(i => i.builtin).map(record => (
                <div key={record.id} className={`plugin-card builtin ${record.config?.enabled ? '' : 'disabled'}`}>
                  <div className="plugin-info">
                    <ProviderIcon provider={record} size={28} />
                    <div>
                      <h3>{record.name}</h3>
                      <span className="plugin-meta">{t('plugins.builtin')} · {record.modelCount ?? 0} {t('plugins.models')}</span>
                    </div>
                  </div>
                  <div className="plugin-actions">
                    <Button variant="ghost" size="sm" onClick={() => setEditing(record)}><Settings2 size={14} />{t('common.edit')}</Button>
                  </div>
                </div>
              ))}</div>
            )}
        )}
      </div>
      <div className="plugins-sidebar">
        {editing && <PluginEditor record={editing} data={data} onClose={() => setEditing(undefined)} onSaved={sync} t={t} />}
        {(!editing) && <div className="sidebar-content">
          <div className="sidebar-section">
            <h3>{t('plugins.sidebar.recentOps')}</h3>
            {data.audit.length === 0 ? <p className="sidebar-muted">{t('plugins.sidebar.noHistory')}</p> : (
              <ul>{data.audit.slice().reverse().slice(0, 20).map((entry, idx) => <li key={`${entry.at}-${idx}`}><span>{new Date(entry.at).toLocaleString()}</span><strong>{t('plugins.audit.' + entry.action) ?? entry.action}</strong><code>{entry.id}</code>{entry.version && <span>v{entry.version}</span>}{entry.enabled !== undefined && <span>{entry.enabled ? t('plugins.enabled') : t('plugins.disabled')}</span>}</li>)}</ul>
            )}
          </div>
          <div className="sidebar-section">
            <h3>{t('plugins.sidebar.devMode')}</h3>
            <label className="switch-row"><Switch checked={data.settings.developerPlugins} onChange={async e => { try { await management('/settings', { developerPlugins: e.target.checked }); await sync() } catch (e) { alert(failureMessage(e)) } }} />{t('plugins.sidebar.devMode')}</label>
            <p className="sidebar-muted">{t('plugins.sidebar.devModeDesc')}</p>
            {data.settings.developerPlugins && (
              <div className="dev-form">
                <label>{t('plugins.sidebar.devPath')}<Input placeholder={t('plugins.sidebar.devPathPlaceholder')} value={''} onChange={e => { /* handled by settings */ }} /></label>
                <label className="check-row"><input type="checkbox" />{t('plugins.sidebar.devAck')}</label>
                <Button onClick={() => { /* handled by settings */ }} disabled={true}><Upload size={14} />{t('plugins.sidebar.installLocal')}</Button>
              </div>
            )}
          </div>
          <div className="sidebar-section">
            <h3>{t('plugins.sidebar.autoUpdate')}</h3>
            <label className="switch-row"><Switch checked={data.settings.autoUpdateExtensions} onChange={async e => { try { await management('/settings', { autoUpdateExtensions: e.target.checked }); await sync() } catch (e) { alert(failureMessage(e)) } }} />{t('plugins.sidebar.autoUpdate')}</label>
            <p className="sidebar-muted">{t('plugins.sidebar.autoUpdateDesc')}</p>
          </div>
        </div>}
      </div>
      {message && <div className="notice notice-enter" role="status">{message}<button className="text-button" onClick={() => setMessage('')}>{t('common.close')}</button></div>}
      {notice && <div className="notice notice-enter" role="status">{notice}<button className="text-button" onClick={() => setNotice('')}>{t('common.close')}</button></div>}
    </div>
  </div>
}

const activeRef = { current: true }